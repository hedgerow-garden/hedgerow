import { randomUUID } from 'node:crypto';
import { alias } from 'drizzle-orm/pg-core';
import { asc, eq, inArray, or } from 'drizzle-orm';
import {
  type AppDatabase,
  companionPairs,
  gardenAreas,
  gardenBeds,
  gardenCareEvents,
  gardenIgnoredPests,
  gardenMemberships,
  gardenNonPlantingAreas,
  gardenPests,
  gardenPestSightings,
  gardenPlantingHarvests,
  gardenPlantings,
  gardens,
  gardenScoutEvents,
  gardenSeasons,
  gardenSoilTests,
  gardenTrays,
  gardenJournalEntries,
  gardenJournalPhotos,
  gardenSeedPackets,
  plants,
  isIntegrityViolation,
} from '@hedgerow/database';
import { domainError, type PropertyBackupDto } from '@hedgerow/shared-types';
import { toBackupContent, type BackupContent } from './backup-content';
import { restoreRows } from './restore-rows';

/** Rows inserted in one statement: well under PostgreSQL's 65,535 parameters. */
const CHUNK = 1000;

/** Every row a restore writes, ids already chosen, in the order they are written. */
export interface PropertyRestoreRows {
  garden: typeof gardens.$inferInsert & { id: string };
  seasons: (typeof gardenSeasons.$inferInsert)[];
  areas: (typeof gardenAreas.$inferInsert)[];
  trays: (typeof gardenTrays.$inferInsert)[];
  beds: (typeof gardenBeds.$inferInsert)[];
  shapes: (typeof gardenNonPlantingAreas.$inferInsert)[];
  plantings: (typeof gardenPlantings.$inferInsert)[];
  harvests: (typeof gardenPlantingHarvests.$inferInsert)[];
  careEvents: (typeof gardenCareEvents.$inferInsert)[];
  scoutEvents: (typeof gardenScoutEvents.$inferInsert)[];
  ignoredPests: (typeof gardenIgnoredPests.$inferInsert)[];
  soilTests: (typeof gardenSoilTests.$inferInsert)[];
  pests: (typeof gardenPests.$inferInsert)[];
  pestSightings: (typeof gardenPestSightings.$inferInsert)[];
  companionPairs: (typeof companionPairs.$inferInsert)[];
  journalEntries: (typeof gardenJournalEntries.$inferInsert)[];
  journalPhotos: (typeof gardenJournalPhotos.$inferInsert)[];
  seedPackets: (typeof gardenSeedPackets.$inferInsert)[];
  /** The journal photos' bytes, for the photo store once the rows are in. */
  photoFiles: Array<{ photoId: string; bytes: Uint8Array; contentType: string }>;
}

/**
 * Where journal photos' bytes are kept: the API passes its photo store,
 * Postgres or an S3 bucket (ADR 0063).
 */
export interface BackupPhotos {
  put(gardenId: string, photoId: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** @returns `null` when the store has no such photo. */
  get(gardenId: string, photoId: string): Promise<Uint8Array | null>;
}

/** Photos read from the store at once while a backup is made. */
const PHOTO_READS = 8;

const otherPlant = alias(plants, 'other_plant');

/**
 * A whole property read for a backup, and a backup written back as a new
 * property in one transaction.
 *
 * @see ADR 0056
 */
export class PropertyBackupRepository {
  /** @param newId - Makes each restored row's id; tests pass a counter. */
  constructor(
    private readonly db: AppDatabase,
    private readonly photos: BackupPhotos,
    private readonly newId: () => string = randomUUID,
  ) {}

  /**
   * A property as its backup file's content; `null` when there is no such
   * property. A photo the store has lost is left out.
   */
  async backupOf(gardenId: string): Promise<BackupContent | null> {
    const read = await this.read(gardenId);
    if (!read) return null;
    const photoData = new Map<string, string>();
    for (let i = 0; i < read.journalPhotos.length; i += PHOTO_READS) {
      await Promise.all(
        read.journalPhotos.slice(i, i + PHOTO_READS).map(async (photo) => {
          const bytes = await this.photos.get(gardenId, photo.id);
          if (bytes) photoData.set(photo.id, Buffer.from(bytes).toString('base64'));
        }),
      );
    }
    return toBackupContent(read, photoData);
  }

  /**
   * Write a backup as a new property owned by `ownerId`, under `name`, with
   * every id new. Plantings, pairs, and seed packets of plants this install's
   * catalog lacks are left out, with what hangs on them.
   *
   * @returns The new property's id, and the names of the plants left out.
   * @throws `VALIDATION_ERROR` when the file links to something it does not
   *   have, or breaks a rule only the database holds (two beds by one name);
   *   `SERVICE_UNAVAILABLE` when the photo store fails. Nothing is kept then.
   */
  async restore(input: {
    ownerId: string;
    name: string;
    backup: PropertyBackupDto;
  }): Promise<{ gardenId: string; leftOut: string[] }> {
    const { backup } = input;
    const keys = [
      ...backup.plantings.map((x) => x.plant.varietyKey),
      ...backup.companionPairs.flatMap((x) => [x.plant.varietyKey, x.otherPlant.varietyKey]),
      ...(backup.seedPackets ?? []).map((x) => x.plant.varietyKey),
    ];
    const plantIds = await this.plantIdsByVarietyKey([...new Set(keys)]);
    const { rows, leftOut } = restoreRows(backup, {
      ownerId: input.ownerId,
      name: input.name,
      plantIds,
      newId: this.newId,
    });
    try {
      await this.write(input.ownerId, rows);
    } catch (err) {
      if (isIntegrityViolation(err)) {
        throw domainError(
          'VALIDATION_ERROR',
          'This backup is damaged: it breaks a rule of a property, such as two beds by one name',
        );
      }
      throw err;
    }
    await this.putPhotos(rows);
    return { gardenId: rows.garden.id, leftOut };
  }

  /**
   * Every row of a property, with each planting's and pair's plant as its
   * variety key; `null` when there is no such property.
   */
  // ponytail: the whole property in memory at once, bounded by the backup
  // format's sizes (tens of MB with photos); stream it if those grow.
  async read(gardenId: string) {
    const [garden] = await this.db.select().from(gardens).where(eq(gardens.id, gardenId));
    if (!garden) return null;
    const plantingIds = this.db
      .select({ id: gardenPlantings.id })
      .from(gardenPlantings)
      .where(eq(gardenPlantings.gardenId, gardenId));
    const areaIds = this.db
      .select({ id: gardenAreas.id })
      .from(gardenAreas)
      .where(eq(gardenAreas.gardenId, gardenId));
    const bedIds = this.db
      .select({ id: gardenBeds.id })
      .from(gardenBeds)
      .where(eq(gardenBeds.gardenId, gardenId));
    const [
      seasons,
      areas,
      trays,
      beds,
      shapes,
      plantings,
      harvests,
      careEvents,
      scoutEvents,
      ignoredPests,
      soilTests,
      pests,
      pestSightings,
      pairs,
      journalEntries,
      journalPhotos,
      seedPackets,
    ] = await Promise.all([
      this.db.select().from(gardenSeasons).where(eq(gardenSeasons.gardenId, gardenId)),
      this.db.select().from(gardenAreas).where(eq(gardenAreas.gardenId, gardenId)),
      this.db.select().from(gardenTrays).where(eq(gardenTrays.gardenId, gardenId)),
      this.db.select().from(gardenBeds).where(eq(gardenBeds.gardenId, gardenId)),
      this.db
        .select()
        .from(gardenNonPlantingAreas)
        .where(eq(gardenNonPlantingAreas.gardenId, gardenId)),
      this.db
        .select({
          planting: gardenPlantings,
          varietyKey: plants.varietyKey,
          commonName: plants.commonName,
          cultivar: plants.cultivar,
        })
        .from(gardenPlantings)
        .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
        .where(eq(gardenPlantings.gardenId, gardenId))
        .orderBy(gardenPlantings.createdAt, gardenPlantings.id),
      this.db
        .select()
        .from(gardenPlantingHarvests)
        .where(inArray(gardenPlantingHarvests.plantingId, plantingIds)),
      this.db
        .select()
        .from(gardenCareEvents)
        .where(inArray(gardenCareEvents.plantingId, plantingIds)),
      this.db.select().from(gardenScoutEvents).where(inArray(gardenScoutEvents.bedId, bedIds)),
      this.db.select().from(gardenIgnoredPests).where(eq(gardenIgnoredPests.gardenId, gardenId)),
      this.db
        .select()
        .from(gardenSoilTests)
        .where(
          or(inArray(gardenSoilTests.areaId, areaIds), inArray(gardenSoilTests.bedId, bedIds)),
        ),
      this.db.select().from(gardenPests).where(eq(gardenPests.gardenId, gardenId)),
      this.db.select().from(gardenPestSightings).where(eq(gardenPestSightings.gardenId, gardenId)),
      this.db
        .select({
          pair: companionPairs,
          plantKey: plants.varietyKey,
          plantName: plants.commonName,
          otherKey: otherPlant.varietyKey,
          otherName: otherPlant.commonName,
        })
        .from(companionPairs)
        .innerJoin(plants, eq(companionPairs.plantId, plants.id))
        .innerJoin(otherPlant, eq(companionPairs.otherPlantId, otherPlant.id))
        .where(eq(companionPairs.gardenId, gardenId)),
      this.db
        .select()
        .from(gardenJournalEntries)
        .where(eq(gardenJournalEntries.gardenId, gardenId))
        .orderBy(asc(gardenJournalEntries.writtenOn), asc(gardenJournalEntries.createdAt)),
      this.db
        .select({ id: gardenJournalPhotos.id, entryId: gardenJournalPhotos.entryId })
        .from(gardenJournalPhotos)
        .where(eq(gardenJournalPhotos.gardenId, gardenId))
        .orderBy(asc(gardenJournalPhotos.createdAt), asc(gardenJournalPhotos.id)),
      this.db
        .select({
          packet: gardenSeedPackets,
          varietyKey: plants.varietyKey,
          name: plants.commonName,
        })
        .from(gardenSeedPackets)
        .innerJoin(plants, eq(gardenSeedPackets.plantId, plants.id))
        .where(eq(gardenSeedPackets.gardenId, gardenId))
        .orderBy(asc(gardenSeedPackets.createdAt), asc(gardenSeedPackets.id)),
    ]);
    return {
      garden,
      seasons,
      areas,
      trays,
      beds,
      shapes,
      plantings,
      harvests,
      careEvents,
      scoutEvents,
      ignoredPests,
      soilTests,
      pests,
      pestSightings,
      pairs,
      journalEntries,
      journalPhotos,
      seedPackets,
    };
  }

  /**
   * Puts the restored photos' bytes in the store, after their rows are in, so
   * a photo is never listed without them. When the store fails the new
   * property is deleted again; the outbox then deletes what the store kept.
   */
  private async putPhotos(rows: PropertyRestoreRows): Promise<void> {
    const gardenId = rows.garden.id;
    try {
      for (const file of rows.photoFiles) {
        await this.photos.put(gardenId, file.photoId, file.bytes, file.contentType);
      }
    } catch {
      // The store's own error may name its bucket or host; a household is
      // told only that the restore did not happen.
      await this.db.delete(gardens).where(eq(gardens.id, gardenId));
      throw domainError(
        'SERVICE_UNAVAILABLE',
        "The backup's photos could not be saved, so nothing was restored; try again",
      );
    }
  }

  /** The catalog's plant ids for these variety keys; a key it lacks is not in the map. */
  async plantIdsByVarietyKey(keys: string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (let i = 0; i < keys.length; i += CHUNK) {
      const rows = await this.db
        .select({ id: plants.id, varietyKey: plants.varietyKey })
        .from(plants)
        .where(inArray(plants.varietyKey, keys.slice(i, i + CHUNK)));
      for (const row of rows) found.set(row.varietyKey, row.id);
    }
    return found;
  }

  /**
   * Write a restored property, its owner's membership, and all its rows, all
   * or nothing.
   */
  async write(ownerId: string, rows: PropertyRestoreRows): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(gardens).values(rows.garden);
      await tx
        .insert(gardenMemberships)
        .values({ gardenId: rows.garden.id, userId: ownerId, role: 'owner' });
      const insert = async (table: Parameters<typeof tx.insert>[0], values: object[]) => {
        for (let i = 0; i < values.length; i += CHUNK) {
          await tx.insert(table).values(values.slice(i, i + CHUNK));
        }
      };
      await insert(gardenSeasons, rows.seasons);
      await insert(gardenAreas, rows.areas);
      await insert(gardenTrays, rows.trays);
      await insert(gardenBeds, rows.beds);
      await insert(gardenNonPlantingAreas, rows.shapes);
      await insert(gardenPlantings, rows.plantings);
      await insert(gardenPlantingHarvests, rows.harvests);
      await insert(gardenCareEvents, rows.careEvents);
      await insert(gardenScoutEvents, rows.scoutEvents);
      await insert(gardenIgnoredPests, rows.ignoredPests);
      await insert(gardenSoilTests, rows.soilTests);
      await insert(gardenPests, rows.pests);
      await insert(gardenPestSightings, rows.pestSightings);
      await insert(companionPairs, rows.companionPairs);
      await insert(gardenJournalEntries, rows.journalEntries);
      await insert(gardenJournalPhotos, rows.journalPhotos);
      await insert(gardenSeedPackets, rows.seedPackets);
    });
  }
}

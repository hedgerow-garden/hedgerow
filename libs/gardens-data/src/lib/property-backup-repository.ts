import { randomUUID } from 'node:crypto';
import { alias } from 'drizzle-orm/pg-core';
import { asc, eq, getTableColumns, inArray, or, sql } from 'drizzle-orm';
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
  gardenVarieties,
  plants,
  isIntegrityViolation,
} from '@hedgerow/database';
import {
  backupPhotoType,
  dataUrlImage,
  domainError,
  JOURNAL_PHOTO_MAX_BYTES,
  photoType,
  type PropertyBackupDto,
} from '@hedgerow/shared-types';
import type { ArchiveFile } from './backup-archive';
import { toBackupContent, type BackupContent, type BackupPhotoPlan } from './backup-content';
import { restoreRows, type PhotoTarget } from './restore-rows';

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
  seedPackets: (typeof gardenSeedPackets.$inferInsert)[];
  varieties: (typeof gardenVarieties.$inferInsert)[];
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

/** Photos read at once while a backup is made, a few MB at most. */
const PHOTO_READS = 8;

/** The longest data URL a planting's photo may be (planting.schemas). */
const PLANTING_PHOTO_MAX_CHARS = 400_000;

/** A planting's photo, as it is kept, from the type the file is named for. */
const dataUrl = (type: string, bytes: Uint8Array) =>
  `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;

/** What a planting row holds but a backup reads apart: its photo, which may be large. */
const { photo: _photo, ...plantingColumns } = getTableColumns(gardenPlantings);

const otherPlant = alias(plants, 'other_plant');

const damaged = (what: string) =>
  domainError('VALIDATION_ERROR', `This backup is damaged: ${what}`);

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
   * A property as its backup's content, and its photos, read a few at a
   * time as the archive asks for them; `null` when there is no such property.
   * A photo the store has lost is not among them.
   */
  async backupOf(
    gardenId: string,
  ): Promise<{ content: BackupContent; photos: AsyncIterable<ArchiveFile> } | null> {
    const read = await this.read(gardenId);
    if (!read) return null;
    const { content, photos } = toBackupContent(read);
    return { content, photos: this.photoFiles(gardenId, photos) };
  }

  private async *photoFiles(gardenId: string, plan: BackupPhotoPlan): AsyncGenerator<ArchiveFile> {
    for (let i = 0; i < plan.plantings.length; i += PHOTO_READS) {
      const batch = plan.plantings.slice(i, i + PHOTO_READS);
      const rows = await this.db
        .select({ id: gardenPlantings.id, photo: gardenPlantings.photo })
        .from(gardenPlantings)
        .where(
          inArray(
            gardenPlantings.id,
            batch.map((p) => p.id),
          ),
        );
      const photos = new Map(rows.map((row) => [row.id, row.photo]));
      for (const { id, name } of batch) {
        const photo = dataUrlImage(photos.get(id) ?? '');
        if (photo) yield { name, bytes: photo.bytes };
      }
    }
    for (let i = 0; i < plan.journal.length; i += PHOTO_READS) {
      const batch = plan.journal.slice(i, i + PHOTO_READS);
      const read = await Promise.all(
        batch.map(async ({ id, name }) => ({ name, bytes: await this.photos.get(gardenId, id) })),
      );
      for (const { name, bytes } of read) if (bytes) yield { name, bytes };
    }
  }

  /**
   * Write a backup as a new property owned by `ownerId`, under `name`, with
   * every id new. Plantings, pairs, and seed packets of plants this install's
   * catalog lacks are left out, with what hangs on them.
   *
   * Then each photo as it arrives: a planting's into its row, a journal
   * photo's row and then its bytes into the store. The property is not
   * the member's to open until the restore answers. A photo the backup names
   * but does not have is left out.
   *
   * @returns The new property's id, and the names of the plants left out.
   * @throws `VALIDATION_ERROR` when the file links to something it does not
   *   have, breaks a rule only the database holds (two beds by one name), or
   *   has a photo it does not name or that is not an image; `CONFLICT` when
   *   the owner made a property by its name since it was picked;
   *   `SERVICE_UNAVAILABLE` when the photo store fails. Nothing is kept then.
   */
  async restore(input: {
    ownerId: string;
    name: string;
    backup: PropertyBackupDto;
    photos: AsyncIterable<ArchiveFile>;
  }): Promise<{ gardenId: string; leftOut: string[] }> {
    const { backup } = input;
    const keys = [
      ...backup.plantings.map((x) => x.plant.varietyKey),
      ...backup.companionPairs.flatMap((x) => [x.plant.varietyKey, x.otherPlant.varietyKey]),
      ...(backup.seedPackets ?? []).map((x) => x.plant.varietyKey),
      ...(backup.varieties ?? []).map((x) => x.plant.varietyKey),
    ];
    const plantIds = await this.plantIdsByVarietyKey([...new Set(keys)]);
    const { rows, leftOut, photos } = restoreRows(backup, {
      ownerId: input.ownerId,
      name: input.name,
      plantIds,
      newId: this.newId,
    });
    let written: boolean;
    try {
      written = await this.write(input.ownerId, rows);
    } catch (err) {
      if (isIntegrityViolation(err)) {
        throw domainError(
          'VALIDATION_ERROR',
          'This backup is damaged: it breaks a rule of a property, such as two beds by one name',
        );
      }
      throw err;
    }
    if (!written) {
      throw domainError(
        'CONFLICT',
        'A property by this name was just made. Restore the backup again to give it another name',
      );
    }
    const gardenId = rows.garden.id;
    try {
      await this.takePhotos(gardenId, input.photos, photos);
    } catch (err) {
      // The rows are in; without every photo they are not the backup.
      await this.db.delete(gardens).where(eq(gardens.id, gardenId));
      throw err;
    }
    return { gardenId, leftOut };
  }

  /**
   * Every row of a property, with each planting's and pair's plant as its
   * variety key; `null` when there is no such property.
   */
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
      varieties,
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
          planting: plantingColumns,
          // Only its type here: the photo itself is read as the archive asks.
          photoType: sql<
            string | null
          >`substring(${gardenPlantings.photo} from '^data:(image/[a-z0-9.+-]{1,20})[;,]')`,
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
        .select({
          id: gardenJournalPhotos.id,
          entryId: gardenJournalPhotos.entryId,
          contentType: gardenJournalPhotos.contentType,
        })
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
      this.db
        .select({
          variety: gardenVarieties,
          varietyKey: plants.varietyKey,
          name: plants.commonName,
        })
        .from(gardenVarieties)
        .innerJoin(plants, eq(gardenVarieties.plantId, plants.id))
        .where(eq(gardenVarieties.gardenId, gardenId))
        .orderBy(asc(gardenVarieties.createdAt), asc(gardenVarieties.id)),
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
      varieties,
    };
  }

  /** Writes each photo of a restore where its target says, as it arrives. */
  private async takePhotos(
    gardenId: string,
    files: AsyncIterable<ArchiveFile>,
    targets: ReadonlyMap<string, PhotoTarget>,
  ): Promise<void> {
    const taken = new Set<string>();
    for await (const { name, bytes } of files) {
      const target = targets.get(name);
      if (!target || taken.has(name)) throw damaged('it has a photo it does not name');
      taken.add(name);
      if ('entryId' in target) await this.takeJournalPhoto(gardenId, target.entryId, bytes);
      else if (target.plantingId) await this.takePlantingPhoto(target.plantingId, name, bytes);
    }
  }

  private async takePlantingPhoto(plantingId: string, name: string, bytes: Uint8Array) {
    const photo = dataUrl(backupPhotoType(name), bytes);
    if (photo.length > PLANTING_PHOTO_MAX_CHARS) throw damaged('a planting photo is too large');
    await this.db.update(gardenPlantings).set({ photo }).where(eq(gardenPlantings.id, plantingId));
  }

  private async takeJournalPhoto(gardenId: string, entryId: string, bytes: Uint8Array) {
    const contentType = photoType(bytes);
    if (!contentType || bytes.byteLength > JOURNAL_PHOTO_MAX_BYTES) {
      throw damaged('a journal photo is not a JPEG, PNG, or WebP image of at most 5 MB');
    }
    const id = this.newId();
    // The row first: if the store then fails, deleting the property queues
    // the photo for deletion from the store too (ADR 0063).
    await this.db
      .insert(gardenJournalPhotos)
      .values({ id, entryId, gardenId, contentType, byteSize: bytes.byteLength });
    try {
      await this.photos.put(gardenId, id, bytes, contentType);
    } catch {
      // The store's own error may name its bucket or host; a household is
      // told only that the restore did not happen.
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
   *
   * @returns `false`, writing nothing, when the owner already has a property
   *   by its name: one made since the free name was picked (#585).
   */
  async write(ownerId: string, rows: PropertyRestoreRows): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const made = await tx
        .insert(gardens)
        .values(rows.garden)
        .onConflictDoNothing({ target: [gardens.ownerId, gardens.nameNormalized] })
        .returning({ id: gardens.id });
      if (made.length === 0) return false;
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
      // Before the plantings and packets that name them.
      await insert(gardenVarieties, rows.varieties);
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
      await insert(gardenSeedPackets, rows.seedPackets);
      return true;
    });
  }
}

import { alias } from 'drizzle-orm/pg-core';
import { eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase } from './db';
import {
  companionPairs,
  gardenAreas,
  gardenBeds,
  gardenCareEvents,
  gardenIgnoredPests,
  gardenMemberships,
  gardenNonPlantingAreas,
  gardenPestSightings,
  gardenPests,
  gardenPlantingHarvests,
  gardenPlantings,
  gardenScoutEvents,
  gardenSeasons,
  gardenSoilTests,
  gardenTrays,
  gardens,
  plants,
} from './schema';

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
}

const otherPlant = alias(plants, 'other_plant');

/**
 * A whole property read for a backup, and a backup written back as a new
 * property in one transaction.
 *
 * @see ADR 0056
 */
export class PropertyBackupRepository {
  constructor(private readonly db: AppDatabase) {}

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
    };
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
    });
  }
}

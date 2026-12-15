import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import type {
  GardenPestDto,
  PestSeverity,
  PestSightingDto,
  PestSource,
} from '@hedgerow/shared-types';
import { returnedRow, type AppDatabase } from './db';
import {
  catalogPests,
  gardenBeds,
  gardenPests,
  gardenPestSightings,
  gardenPlantings,
  plants,
  users,
} from './schema';

/** A catalog pest as the sighting lookup needs it. */
export interface CatalogPestSummary {
  id: string;
  name: string;
  aliases: string[];
  crops: string[];
}

/** What a new sighting stores; the pest is exactly one of the two ids. */
export interface NewPestSighting {
  gardenId: string;
  bedId: string;
  plantingId: string | null;
  catalogPestId: string | null;
  gardenPestId: string | null;
  seenOn: string;
  severity: PestSeverity;
  note: string | null;
  recordedBy: string;
}

/**
 * Sightings of pests on beds, and a property's own pests.
 *
 * @see ADR 0051
 */
export class PestSightingRepository {
  constructor(private readonly db: AppDatabase) {}

  /** Every pest in the shared catalog, A to Z. */
  async catalogPests(): Promise<CatalogPestSummary[]> {
    return this.db
      .select({
        id: catalogPests.id,
        name: catalogPests.name,
        aliases: catalogPests.aliases,
        crops: catalogPests.crops,
      })
      .from(catalogPests)
      .orderBy(asc(catalogPests.name));
  }

  /** The ones of these crop ids the catalog holds (a crop's own row, keyed `dataset:<id>`). */
  async knownCrops(cropIds: string[]): Promise<string[]> {
    if (cropIds.length === 0) return [];
    const rows = await this.db
      .select({ varietyKey: plants.varietyKey })
      .from(plants)
      .where(
        inArray(
          plants.varietyKey,
          cropIds.map((id) => `dataset:${id}`),
        ),
      );
    return rows.map((row) => row.varietyKey.slice('dataset:'.length));
  }

  /** The crop ids growing in a bed: plantings placed there and not yet harvested. */
  async bedCrops(gardenId: string, bedId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ cropId: plants.cropId })
      .from(gardenPlantings)
      .innerJoin(plants, eq(plants.id, gardenPlantings.plantId))
      .where(
        and(
          eq(gardenPlantings.gardenId, gardenId),
          eq(gardenPlantings.bedId, bedId),
          isNull(gardenPlantings.harvestedOn),
        ),
      );
    return rows.flatMap((row) => (row.cropId ? [row.cropId] : []));
  }

  /** The property's own pests, A to Z, each with how many sightings name it. */
  async listGardenPests(gardenId: string): Promise<GardenPestDto[]> {
    const rows = await this.db
      .select({
        id: gardenPests.id,
        name: gardenPests.name,
        crops: gardenPests.crops,
        sightings: count(gardenPestSightings.id),
      })
      .from(gardenPests)
      .leftJoin(gardenPestSightings, eq(gardenPestSightings.gardenPestId, gardenPests.id))
      .where(eq(gardenPests.gardenId, gardenId))
      .groupBy(gardenPests.id)
      .orderBy(asc(gardenPests.name));
    return rows.map((row) => ({ ...row, sightings: Number(row.sightings) }));
  }

  /**
   * One of the property's own pests.
   *
   * @returns `null` when this property has none by that id.
   */
  async getGardenPest(gardenId: string, id: string): Promise<GardenPestDto | null> {
    return (await this.listGardenPests(gardenId)).find((pest) => pest.id === id) ?? null;
  }

  /** Adds one of the property's own pests. Throws a unique violation when the name is taken. */
  async insertGardenPest(input: {
    gardenId: string;
    name: string;
    crops: string[];
    createdBy: string;
  }): Promise<string> {
    const row = returnedRow(
      await this.db.insert(gardenPests).values(input).returning({ id: gardenPests.id }),
    );
    return row.id;
  }

  /** Renames a property's pest or changes its crops. Throws a unique violation when the name is taken. */
  async updateGardenPest(gardenId: string, id: string, patch: { name: string; crops: string[] }) {
    await this.db
      .update(gardenPests)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(gardenPests.gardenId, gardenId), eq(gardenPests.id, id)));
  }

  /** Deletes a property's pest; the caller refuses first when sightings name it. */
  async deleteGardenPest(gardenId: string, id: string) {
    await this.db
      .delete(gardenPests)
      .where(and(eq(gardenPests.gardenId, gardenId), eq(gardenPests.id, id)));
  }

  /** A property's sightings, newest first; with `bedId`, that bed's only. */
  async listSightings(gardenId: string, bedId?: string): Promise<PestSightingDto[]> {
    return this.selectSightings(
      bedId
        ? and(eq(gardenPestSightings.gardenId, gardenId), eq(gardenPestSightings.bedId, bedId))
        : eq(gardenPestSightings.gardenId, gardenId),
    );
  }

  /**
   * One sighting of this property.
   *
   * @returns `null` when this property has none by that id.
   */
  async getSighting(gardenId: string, id: string): Promise<PestSightingDto | null> {
    const [row] = await this.selectSightings(
      and(eq(gardenPestSightings.gardenId, gardenId), eq(gardenPestSightings.id, id)),
    );
    return row ?? null;
  }

  async insertSighting(input: NewPestSighting): Promise<string> {
    const row = returnedRow(
      await this.db
        .insert(gardenPestSightings)
        .values(input)
        .returning({ id: gardenPestSightings.id }),
    );
    return row.id;
  }

  /** Changes a sighting's day, how bad it was, or its note. */
  async updateSighting(
    gardenId: string,
    id: string,
    patch: { seenOn?: string; severity?: PestSeverity; note?: string | null },
  ) {
    await this.db
      .update(gardenPestSightings)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(gardenPestSightings.gardenId, gardenId), eq(gardenPestSightings.id, id)));
  }

  async deleteSighting(gardenId: string, id: string) {
    await this.db
      .delete(gardenPestSightings)
      .where(and(eq(gardenPestSightings.gardenId, gardenId), eq(gardenPestSightings.id, id)));
  }

  private async selectSightings(where: ReturnType<typeof and>): Promise<PestSightingDto[]> {
    const rows = await this.db
      .select({
        id: gardenPestSightings.id,
        bedId: gardenPestSightings.bedId,
        bedName: gardenBeds.name,
        plantingId: gardenPestSightings.plantingId,
        catalogPestId: gardenPestSightings.catalogPestId,
        catalogPestName: catalogPests.name,
        gardenPestId: gardenPestSightings.gardenPestId,
        gardenPestName: gardenPests.name,
        seenOn: gardenPestSightings.seenOn,
        severity: gardenPestSightings.severity,
        note: gardenPestSightings.note,
        recorderName: users.displayName,
        recorderEmail: users.email,
      })
      .from(gardenPestSightings)
      .innerJoin(gardenBeds, eq(gardenBeds.id, gardenPestSightings.bedId))
      .leftJoin(catalogPests, eq(catalogPests.id, gardenPestSightings.catalogPestId))
      .leftJoin(gardenPests, eq(gardenPests.id, gardenPestSightings.gardenPestId))
      .leftJoin(users, eq(users.id, gardenPestSightings.recordedBy))
      .where(where)
      .orderBy(desc(gardenPestSightings.seenOn), desc(gardenPestSightings.createdAt));
    return rows.map((row) => {
      const source: PestSource = row.gardenPestId ? 'property' : 'catalog';
      const pestId = row.gardenPestId ?? row.catalogPestId ?? '';
      return {
        id: row.id,
        bedId: row.bedId,
        bedName: row.bedName,
        plantingId: row.plantingId,
        // A catalog pest a later release dropped keeps its id as its name.
        pest: { source, id: pestId, name: row.gardenPestName ?? row.catalogPestName ?? pestId },
        seenOn: row.seenOn,
        severity: row.severity as PestSeverity,
        note: row.note,
        recordedBy: row.recorderName ?? row.recorderEmail ?? null,
      };
    });
  }
}

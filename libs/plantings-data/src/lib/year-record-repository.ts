import { and, asc, between, desc, eq, inArray, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type {
  BedPestDto,
  CompanionPairDto,
  PriorCropDto,
  SeasonPlantingDto,
} from '@hedgerow/shared-types';
import {
  type AppDatabase,
  catalogCompanions,
  catalogPests,
  companionPairs,
  gardenBeds,
  gardenPests,
  gardenPestSightings,
  gardenPlantings,
  gardenSeasons,
  plants,
} from '@hedgerow/database';

const otherPlant = alias(plants, 'companion_other');

/**
 * A property's seasons: which year is open, closing it (keeping a snapshot of
 * what grew where), and the companion pairs a household adds.
 */
export class YearRecordRepository {
  constructor(private readonly db: AppDatabase) {}

  async openYear(gardenId: string): Promise<number | null> {
    const [row] = await this.db
      .select({ year: gardenSeasons.year })
      .from(gardenSeasons)
      .where(and(eq(gardenSeasons.gardenId, gardenId), eq(gardenSeasons.status, 'open')))
      .orderBy(desc(gardenSeasons.year))
      .limit(1);
    return row?.year ?? null;
  }

  /** The current season: the open one, or the calendar year before any is closed. */
  async currentYear(gardenId: string, now = new Date()): Promise<number> {
    return (await this.openYear(gardenId)) ?? now.getUTCFullYear();
  }

  async close(gardenId: string, now = new Date()) {
    const closedYear = (await this.openYear(gardenId)) ?? now.getUTCFullYear();
    const openYear = closedYear + 1;
    await this.db.transaction(async (tx) => {
      await tx
        .insert(gardenSeasons)
        .values({ gardenId, year: closedYear, status: 'closed', closedAt: now })
        .onConflictDoUpdate({
          target: [gardenSeasons.gardenId, gardenSeasons.year],
          set: { status: 'closed', closedAt: now },
        });
      await tx
        .insert(gardenSeasons)
        .values({ gardenId, year: openYear, status: 'open', closedAt: null })
        .onConflictDoUpdate({
          target: [gardenSeasons.gardenId, gardenSeasons.year],
          set: { status: 'open', closedAt: null },
        });
      await tx
        .update(gardenPlantings)
        .set({ seasonYear: openYear, updatedAt: now })
        .where(and(eq(gardenPlantings.gardenId, gardenId), ne(gardenPlantings.life, 'annual')));
    });
    return { closedYear, openYear };
  }

  async snapshot(gardenId: string) {
    const openYear = (await this.openYear(gardenId)) ?? new Date().getUTCFullYear();
    const [closed] = await this.db
      .select({ year: gardenSeasons.year })
      .from(gardenSeasons)
      .where(
        and(
          eq(gardenSeasons.gardenId, gardenId),
          eq(gardenSeasons.year, openYear - 1),
          eq(gardenSeasons.status, 'closed'),
        ),
      )
      .limit(1);
    const review = closed ? await this.rowsForYear(gardenId, closed.year) : [];
    const current = await this.rowsForYear(gardenId, openYear);
    const already = new Set(
      current.filter((row) => row.bedId).map((row) => `${row.bedId}:${row.plantId}`),
    );
    const seen = new Set<string>();
    const plantAgain = [];
    for (const row of review) {
      if (row.life !== 'annual' || !row.bedId || !row.bedName) continue;
      const key = `${row.bedId}:${row.plantId}`;
      if (seen.has(key) || already.has(key)) continue;
      seen.add(key);
      plantAgain.push({
        plantId: row.plantId,
        bedId: row.bedId,
        commonName: row.commonName,
        bedName: row.bedName,
      });
    }
    return {
      openYear,
      closedYear: closed?.year ?? null,
      review,
      plantAgain,
      pairs: await this.listPairs(gardenId),
      householdPlants: await this.householdPlants(gardenId),
    };
  }

  /**
   * Rotation hints and the pests seen on each bed, from the season before
   * `seasonYear` (the current one by default), and companion pairs.
   */
  async layoutAdvice(
    gardenId: string,
    seasonYear?: number,
  ): Promise<{ prior: PriorCropDto[]; pests: BedPestDto[]; pairs: CompanionPairDto[] }> {
    const year = seasonYear ?? (await this.currentYear(gardenId));
    const rows = await this.rowsForYear(gardenId, year - 1);
    const seen = new Set<string>();
    const prior: PriorCropDto[] = [];
    for (const row of rows) {
      if (row.life !== 'annual' || !row.bedId) continue;
      const key = `${row.bedId}:${row.plantId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      prior.push({
        bedId: row.bedId,
        plantId: row.plantId,
        commonName: row.commonName,
        family: row.family ?? null,
      });
    }
    const household = await this.listPairs(gardenId);
    return {
      prior,
      pests: await this.pestHistory(gardenId, year - 1),
      pairs: [...household, ...(await this.catalogPairs(gardenId, household))],
    };
  }

  /**
   * Each pest seen on each bed in calendar year `year`, on the latest day it
   * was seen (ADR 0051, decision 6). A catalog pest a later release dropped
   * gives no advice, so it is left out.
   */
  private async pestHistory(gardenId: string, year: number): Promise<BedPestDto[]> {
    const rows = await this.db
      .select({
        bedId: gardenPestSightings.bedId,
        catalogName: catalogPests.name,
        catalogCrops: catalogPests.crops,
        ownName: gardenPests.name,
        ownCrops: gardenPests.crops,
        seenOn: gardenPestSightings.seenOn,
      })
      .from(gardenPestSightings)
      .leftJoin(catalogPests, eq(catalogPests.id, gardenPestSightings.catalogPestId))
      .leftJoin(gardenPests, eq(gardenPests.id, gardenPestSightings.gardenPestId))
      .where(
        and(
          eq(gardenPestSightings.gardenId, gardenId),
          between(gardenPestSightings.seenOn, `${year}-01-01`, `${year}-12-31`),
        ),
      )
      .orderBy(desc(gardenPestSightings.seenOn));
    const latest = new Map<string, BedPestDto>();
    for (const row of rows) {
      const pestName = row.catalogName ?? row.ownName;
      const crops = row.catalogCrops ?? row.ownCrops;
      const key = `${row.bedId}:${pestName}`;
      if (!pestName || !crops || latest.has(key)) continue;
      latest.set(key, { bedId: row.bedId, pestName, crops, seenOn: row.seenOn });
    }
    return [...latest.values()];
  }

  /**
   * Dataset companion pairs between plants planted in this property, as
   * plant pairs the planner can show. A household pair for the same two
   * plants wins, whatever its kind (ADR 0030).
   */
  private async catalogPairs(
    gardenId: string,
    household: CompanionPairDto[],
  ): Promise<CompanionPairDto[]> {
    const byCrop = await this.plantedByCrop(gardenId);
    if (byCrop.size === 0) return [];
    const key = (a: string, b: string) => [a, b].sort().join(':');
    const taken = new Set(household.map((pair) => key(pair.plantId, pair.otherPlantId)));
    const out: CompanionPairDto[] = [];
    // The catalog's pairs are read through the shared schema, not the plant
    // catalog's repository (ADR 0057, decision 5). Only pairs whose crops are
    // both planted here matter.
    const crops = [...byCrop.keys()];
    const pairs = await this.db
      .select({
        cropId: catalogCompanions.cropId,
        otherCropId: catalogCompanions.otherCropId,
        kind: catalogCompanions.kind,
        reason: catalogCompanions.reason,
      })
      .from(catalogCompanions)
      .where(
        and(
          inArray(catalogCompanions.cropId, crops),
          inArray(catalogCompanions.otherCropId, crops),
        ),
      );
    for (const pair of pairs) {
      for (const plant of byCrop.get(pair.cropId) ?? []) {
        for (const other of byCrop.get(pair.otherCropId) ?? []) {
          const k = key(plant.id, other.id);
          if (plant.id === other.id || taken.has(k)) continue;
          taken.add(k);
          out.push({
            id: `catalog:${k}`,
            plantId: plant.id,
            otherPlantId: other.id,
            plantName: plant.commonName,
            otherName: other.commonName,
            kind: pair.kind === 'hinders' ? 'hinders' : 'helps',
            reason: pair.reason,
          });
        }
      }
    }
    return out;
  }

  /** The plants planted in this property, grouped by crop; plants with no crop are left out. */
  private async plantedByCrop(gardenId: string) {
    const planted = await this.db
      .selectDistinct({ id: plants.id, commonName: plants.commonName, cropId: plants.cropId })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .where(eq(gardenPlantings.gardenId, gardenId));
    const byCrop = new Map<string, Array<{ id: string; commonName: string }>>();
    for (const plant of planted) {
      if (!plant.cropId) continue;
      byCrop.set(plant.cropId, [...(byCrop.get(plant.cropId) ?? []), plant]);
    }
    return byCrop;
  }

  async addPair(input: {
    gardenId: string;
    plantId: string;
    otherPlantId: string;
    kind: string;
    reason: string;
  }) {
    await this.db
      .insert(companionPairs)
      .values(input)
      .onConflictDoUpdate({
        target: [
          companionPairs.gardenId,
          companionPairs.plantId,
          companionPairs.otherPlantId,
          companionPairs.kind,
        ],
        set: { reason: input.reason },
      });
  }

  async listPairs(gardenId: string): Promise<CompanionPairDto[]> {
    const rows = await this.db
      .select({
        id: companionPairs.id,
        plantId: companionPairs.plantId,
        otherPlantId: companionPairs.otherPlantId,
        plantName: plants.commonName,
        otherName: otherPlant.commonName,
        kind: companionPairs.kind,
        reason: companionPairs.reason,
      })
      .from(companionPairs)
      .innerJoin(plants, eq(companionPairs.plantId, plants.id))
      .innerJoin(otherPlant, eq(companionPairs.otherPlantId, otherPlant.id))
      .where(eq(companionPairs.gardenId, gardenId))
      .orderBy(asc(plants.commonName));
    return rows.map((row) => ({
      ...row,
      kind: row.kind as CompanionPairDto['kind'],
    }));
  }

  private async householdPlants(gardenId: string) {
    return this.db
      .selectDistinct({ id: plants.id, commonName: plants.commonName })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .where(eq(gardenPlantings.gardenId, gardenId))
      .orderBy(asc(plants.commonName));
  }

  private async rowsForYear(gardenId: string, year: number): Promise<SeasonPlantingDto[]> {
    const rows = await this.db
      .select({
        id: gardenPlantings.id,
        plantId: gardenPlantings.plantId,
        commonName: plants.commonName,
        family: plants.family,
        bedId: gardenPlantings.bedId,
        bedName: gardenBeds.name,
        note: gardenPlantings.note,
        harvestedOn: gardenPlantings.harvestedOn,
        life: gardenPlantings.life,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenBeds, eq(gardenPlantings.bedId, gardenBeds.id))
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.seasonYear, year)))
      .orderBy(asc(gardenBeds.name), asc(plants.commonName));
    return rows.map((row) => ({
      ...row,
      life: row.life as SeasonPlantingDto['life'],
    }));
  }
}

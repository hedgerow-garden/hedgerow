import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  type AppDatabase,
  gardenAreas,
  gardenBeds,
  gardenPlantingHarvests,
  gardenPlantings,
  gardenTrays,
  gardenVarieties,
  plants,
  returnedRow,
  users,
} from '@hedgerow/database';

/** Plantings of the open season, plus perennials and trees carried across seasons. */
/** The property's current season: its open one, or the calendar year before any is closed. */
function currentSeasonSql(gardenId: string) {
  return sql`coalesce((
    SELECT year FROM garden_seasons
    WHERE garden_id = ${gardenId} AND status = 'open'
    ORDER BY year DESC
    LIMIT 1
  ), ${new Date().getUTCFullYear()})`;
}

/**
 * A query filter for the plantings of a season: its annuals, and every
 * perennial and tree, which persist across seasons (principle VIII). Before a
 * property closes its first season, the current one also keeps annuals from
 * earlier years, as it always has.
 *
 * @param seasonYear - The current season when left out.
 * @param withNext - Adds the annuals of the season after it, which are planned.
 * @see ADR 0040
 */
export function visiblePlantings(gardenId: string, seasonYear?: number, withNext = false) {
  const current = currentSeasonSql(gardenId);
  const year = seasonYear ?? current;
  const neverClosed = sql`NOT EXISTS (
    SELECT 1 FROM garden_seasons WHERE garden_id = ${gardenId} AND status = 'open'
  )`;
  return and(
    eq(gardenPlantings.gardenId, gardenId),
    sql`(
      ${gardenPlantings.life} <> 'annual'
      OR ${gardenPlantings.seasonYear} = ${year}
      OR (${year} = ${current} AND ${neverClosed} AND ${gardenPlantings.seasonYear} < ${year})
      ${withNext ? sql`OR ${gardenPlantings.seasonYear} = ${year} + 1` : sql``}
    )`,
  );
}

/** The plant offered in place of a planting's retired one (#426). */
const replacement = alias(plants, 'replacement');
const replacementColumns = {
  replacementId: replacement.id,
  replacementCommonName: replacement.commonName,
  replacementCultivar: replacement.cultivar,
  replacementPlantType: replacement.plantType,
};
/** Only a retired plant's replacement, and only while it is offered. */
const replacementJoin = and(
  eq(plants.status, 'deprecated'),
  eq(replacement.varietyKey, plants.replacedByKey),
  eq(replacement.status, 'active'),
);

/** A planting's own variety (#308), joined where its name is shown. */
const varietyJoin = eq(gardenPlantings.varietyId, gardenVarieties.id);
/** The property's own variety's name, else the catalog plant's cultivar. */
const cultivar = sql<string | null>`coalesce(${gardenVarieties.name}, ${plants.cultivar})`;

/**
 * A property's plantings: their records, where they sit on the plan, and the
 * views the plan, reminders, and calendar read.
 */
export class PlantingRepository {
  constructor(private readonly db: AppDatabase) {}

  async listByGarden(gardenId: string, page: number, pageSize: number, seasonYear?: number) {
    const offset = (page - 1) * pageSize;
    const where = visiblePlantings(gardenId, seasonYear);

    const rows = await this.db
      .select({
        id: gardenPlantings.id,
        gardenId: gardenPlantings.gardenId,
        plantId: gardenPlantings.plantId,
        varietyId: gardenPlantings.varietyId,
        bedId: gardenPlantings.bedId,
        trayId: gardenPlantings.trayId,
        plannedOn: gardenPlantings.plannedOn,
        plantedOn: gardenPlantings.plantedOn,
        harvestedOn: gardenPlantings.harvestedOn,
        startMethod: gardenPlantings.startMethod,
        indoorStartedOn: gardenPlantings.indoorStartedOn,
        seasonYear: gardenPlantings.seasonYear,
        life: gardenPlantings.life,
        note: gardenPlantings.note,
        photo: gardenPlantings.photo,
        plantedYear: gardenPlantings.plantedYear,
        rootstock: gardenPlantings.rootstock,
        yearsToFruit: gardenPlantings.yearsToFruit,
        spacingFeet: gardenPlantings.spacingFeet,
        createdAt: gardenPlantings.createdAt,
        updatedAt: gardenPlantings.updatedAt,
        commonName: plants.commonName,
        species: plants.species,
        cultivar,
        plantType: plants.plantType,
        status: plants.status,
        namedRootstocks: plants.namedRootstocks,
        zoneMin: plants.zoneMin,
        rootstockGrowth: plants.rootstockGrowth,
        ...replacementColumns,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, varietyJoin)
      .leftJoin(replacement, replacementJoin)
      .where(where)
      .orderBy(desc(gardenPlantings.createdAt), desc(gardenPlantings.id))
      .limit(pageSize)
      .offset(offset);

    const [total] = await this.db.select({ value: count() }).from(gardenPlantings).where(where);

    return {
      items: rows,
      totalCount: Number(total?.value ?? 0),
      page,
      pageSize,
    };
  }

  async getById(id: string) {
    const [row] = await this.db
      .select()
      .from(gardenPlantings)
      .where(eq(gardenPlantings.id, id))
      .limit(1);
    return row ?? null;
  }

  async getInGarden(gardenId: string, id: string) {
    const [row] = await this.db
      .select({
        id: gardenPlantings.id,
        gardenId: gardenPlantings.gardenId,
        plantId: gardenPlantings.plantId,
        varietyId: gardenPlantings.varietyId,
        bedId: gardenPlantings.bedId,
        trayId: gardenPlantings.trayId,
        plannedOn: gardenPlantings.plannedOn,
        plantedOn: gardenPlantings.plantedOn,
        harvestedOn: gardenPlantings.harvestedOn,
        layoutXInches: gardenPlantings.layoutXInches,
        layoutYInches: gardenPlantings.layoutYInches,
        startMethod: gardenPlantings.startMethod,
        indoorStartedOn: gardenPlantings.indoorStartedOn,
        seasonYear: gardenPlantings.seasonYear,
        life: gardenPlantings.life,
        note: gardenPlantings.note,
        photo: gardenPlantings.photo,
        plantedYear: gardenPlantings.plantedYear,
        rootstock: gardenPlantings.rootstock,
        yearsToFruit: gardenPlantings.yearsToFruit,
        spacingFeet: gardenPlantings.spacingFeet,
        createdAt: gardenPlantings.createdAt,
        updatedAt: gardenPlantings.updatedAt,
        commonName: plants.commonName,
        species: plants.species,
        cultivar,
        plantType: plants.plantType,
        status: plants.status,
        spacingInches: plants.spacingInches,
        namedRootstocks: plants.namedRootstocks,
        zoneMin: plants.zoneMin,
        rootstockGrowth: plants.rootstockGrowth,
        ...replacementColumns,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, varietyJoin)
      .leftJoin(replacement, replacementJoin)
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.id, id)))
      .limit(1);
    return row ?? null;
  }

  async insert(input: {
    id?: string;
    gardenId: string;
    plantId: string;
    varietyId?: string | null;
    bedId: string | null;
    trayId?: string | null;
    plannedOn?: string | null;
    plantedOn: string | null;
    harvestedOn: string | null;
    startMethod?: string;
    indoorStartedOn?: string | null;
    clientMutationId?: string;
    life?: string;
    seasonYear?: number;
    note?: string | null;
    photo?: string | null;
    plantedYear?: number | null;
    rootstock?: string | null;
    yearsToFruit?: number | null;
    spacingFeet?: number | null;
  }) {
    const row = returnedRow(
      await this.db
        .insert(gardenPlantings)
        .values({
          id: input.id,
          gardenId: input.gardenId,
          plantId: input.plantId,
          varietyId: input.varietyId ?? null,
          bedId: input.bedId,
          trayId: input.trayId ?? null,
          plannedOn: input.plannedOn ?? null,
          plantedOn: input.plantedOn,
          harvestedOn: input.harvestedOn,
          startMethod: input.startMethod ?? 'direct_seed',
          indoorStartedOn: input.indoorStartedOn ?? null,
          clientMutationId: input.clientMutationId ?? null,
          life: input.life ?? 'annual',
          // The property's open season, so a planting added after a season is
          // closed lands in the next one; the calendar year before any is closed.
          seasonYear:
            input.seasonYear ??
            sql`coalesce((
            SELECT year FROM garden_seasons
            WHERE garden_id = ${input.gardenId} AND status = 'open'
            ORDER BY year DESC LIMIT 1
          ), ${new Date().getUTCFullYear()})`,
          note: input.note ?? null,
          photo: input.photo || null,
          plantedYear: input.plantedYear ?? null,
          rootstock: input.rootstock ?? null,
          yearsToFruit: input.yearsToFruit ?? null,
          spacingFeet: input.spacingFeet ?? null,
        })
        .returning(),
    );
    if (input.harvestedOn) await this.rememberHarvest(row.id, input.harvestedOn);
    return row;
  }

  async update(
    gardenId: string,
    id: string,
    patch: {
      plantId?: string;
      varietyId?: string | null;
      plannedOn?: string | null;
      plantedOn?: string | null;
      harvestedOn?: string | null;
      bedId?: string | null;
      trayId?: string | null;
      clientMutationId?: string;
      life?: string;
      note?: string | null;
      photo?: string | null;
      plantedYear?: number | null;
      rootstock?: string | null;
      yearsToFruit?: number | null;
      spacingFeet?: number | null;
    },
  ) {
    const [row] = await this.db
      .update(gardenPlantings)
      // Drizzle leaves out a field that is undefined, so only the given ones change.
      .set({
        ...patch,
        ...(patch.photo !== undefined ? { photo: patch.photo || null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.id, id)))
      .returning();
    if (row && patch.harvestedOn) await this.rememberHarvest(row.id, patch.harvestedOn);
    return row ?? null;
  }

  async delete(gardenId: string, id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(gardenPlantings)
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.id, id)))
      .returning({ id: gardenPlantings.id });
    return deleted.length > 0;
  }

  /** The property's own varieties, to pick from for a planting (#308). */
  async listVarieties(gardenId: string) {
    return this.db
      .select({
        id: gardenVarieties.id,
        plantId: gardenVarieties.plantId,
        name: gardenVarieties.name,
      })
      .from(gardenVarieties)
      .where(eq(gardenVarieties.gardenId, gardenId))
      .orderBy(gardenVarieties.nameNormalized);
  }

  /** @returns `null` when the property has no such variety. */
  async findVariety(gardenId: string, id: string) {
    const [row] = await this.db
      .select({ id: gardenVarieties.id, plantId: gardenVarieties.plantId })
      .from(gardenVarieties)
      .where(and(eq(gardenVarieties.gardenId, gardenId), eq(gardenVarieties.id, id)))
      .limit(1);
    return row ?? null;
  }

  async listAllForLayout(gardenId: string, seasonYear?: number) {
    return this.db
      .select({
        id: gardenPlantings.id,
        gardenId: gardenPlantings.gardenId,
        plantId: gardenPlantings.plantId,
        bedId: gardenPlantings.bedId,
        layoutXInches: gardenPlantings.layoutXInches,
        layoutYInches: gardenPlantings.layoutYInches,
        startMethod: gardenPlantings.startMethod,
        indoorStartedOn: gardenPlantings.indoorStartedOn,
        plannedOn: gardenPlantings.plannedOn,
        plantedOn: gardenPlantings.plantedOn,
        trayId: gardenPlantings.trayId,
        createdAt: gardenPlantings.createdAt,
        updatedAt: gardenPlantings.updatedAt,
        commonName: plants.commonName,
        species: plants.species,
        cultivar,
        plantType: plants.plantType,
        status: plants.status,
        spacingInches: plants.spacingInches,
        sunRequirements: plants.sunRequirements,
        family: plants.family,
        cropId: plants.cropId,
        soilPhMin: plants.soilPhMin,
        soilPhMax: plants.soilPhMax,
        seedsPerGramMin: plants.seedsPerGramMin,
        seedsPerGramMax: plants.seedsPerGramMax,
        minGerminationPercent: plants.minGerminationPercent,
        seedViabilityYears: plants.seedViabilityYears,
        life: gardenPlantings.life,
        spacingFeet: gardenPlantings.spacingFeet,
        rootstock: gardenPlantings.rootstock,
        dwarfSpacingInches: plants.dwarfSpacingInches,
        semiDwarfSpacingInches: plants.semiDwarfSpacingInches,
        standardSpacingInches: plants.standardSpacingInches,
        namedRootstocks: plants.namedRootstocks,
        zoneMin: plants.zoneMin,
        rootstockGrowth: plants.rootstockGrowth,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, varietyJoin)
      .where(visiblePlantings(gardenId, seasonYear))
      .orderBy(desc(gardenPlantings.createdAt), desc(gardenPlantings.id));
  }

  /**
   * Every planting a property ever had, every season, with the names of its
   * plant, area, bed, and tray, oldest season first, for a spreadsheet (#301).
   */
  async listForExport(gardenId: string) {
    return this.db
      .select({
        id: gardenPlantings.id,
        seasonYear: gardenPlantings.seasonYear,
        life: gardenPlantings.life,
        startMethod: gardenPlantings.startMethod,
        plannedOn: gardenPlantings.plannedOn,
        indoorStartedOn: gardenPlantings.indoorStartedOn,
        plantedOn: gardenPlantings.plantedOn,
        harvestedOn: gardenPlantings.harvestedOn,
        plantedYear: gardenPlantings.plantedYear,
        rootstock: gardenPlantings.rootstock,
        yearsToFruit: gardenPlantings.yearsToFruit,
        note: gardenPlantings.note,
        commonName: plants.commonName,
        cultivar,
        species: plants.species,
        areaName: gardenAreas.name,
        bedName: gardenBeds.name,
        trayName: gardenTrays.name,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, varietyJoin)
      .leftJoin(gardenBeds, eq(gardenPlantings.bedId, gardenBeds.id))
      .leftJoin(gardenTrays, eq(gardenPlantings.trayId, gardenTrays.id))
      .leftJoin(
        gardenAreas,
        sql`${gardenAreas.id} = coalesce(${gardenBeds.areaId}, ${gardenTrays.areaId})`,
      )
      .where(eq(gardenPlantings.gardenId, gardenId))
      .orderBy(gardenPlantings.seasonYear, gardenPlantings.createdAt, gardenPlantings.id);
  }

  async setPlacement(
    gardenId: string,
    id: string,
    placement: { bedId: string; xInches: number; yInches: number },
  ) {
    const [row] = await this.db
      .update(gardenPlantings)
      .set({
        bedId: placement.bedId,
        layoutXInches: placement.xInches,
        layoutYInches: placement.yInches,
        // Planted out: the seedling has left its tray.
        trayId: null,
        updatedAt: new Date(),
      })
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.id, id)))
      .returning();
    return row ?? null;
  }

  async clearLayoutCoords(gardenId: string, id: string) {
    const [row] = await this.db
      .update(gardenPlantings)
      .set({ layoutXInches: null, layoutYInches: null, updatedAt: new Date() })
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.id, id)))
      .returning();
    return row ?? null;
  }

  async clearPlacement(gardenId: string, id: string) {
    const [row] = await this.db
      .update(gardenPlantings)
      .set({
        bedId: null,
        layoutXInches: null,
        layoutYInches: null,
        updatedAt: new Date(),
      })
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.id, id)))
      .returning();
    return row ?? null;
  }

  async deleteDirectSeedInBed(gardenId: string, bedId: string) {
    await this.db
      .delete(gardenPlantings)
      .where(
        and(
          eq(gardenPlantings.gardenId, gardenId),
          eq(gardenPlantings.bedId, bedId),
          eq(gardenPlantings.startMethod, 'direct_seed'),
        ),
      );
  }

  async unassignTransplantsInBed(gardenId: string, bedId: string) {
    await this.db
      .update(gardenPlantings)
      .set({
        bedId: null,
        layoutXInches: null,
        layoutYInches: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(gardenPlantings.gardenId, gardenId),
          eq(gardenPlantings.bedId, bedId),
          eq(gardenPlantings.startMethod, 'transplant'),
        ),
      );
  }

  async listUnplacedTransplants(gardenId: string) {
    return this.db
      .select({
        id: gardenPlantings.id,
        gardenId: gardenPlantings.gardenId,
        plantId: gardenPlantings.plantId,
        bedId: gardenPlantings.bedId,
        layoutXInches: gardenPlantings.layoutXInches,
        layoutYInches: gardenPlantings.layoutYInches,
        startMethod: gardenPlantings.startMethod,
        indoorStartedOn: gardenPlantings.indoorStartedOn,
        createdAt: gardenPlantings.createdAt,
        updatedAt: gardenPlantings.updatedAt,
        commonName: plants.commonName,
        species: plants.species,
        cultivar,
        plantType: plants.plantType,
        status: plants.status,
        spacingInches: plants.spacingInches,
        waterIntervalDays: plants.waterIntervalDays,
        fertilizeIntervalDays: plants.fertilizeIntervalDays,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, varietyJoin)
      .where(
        and(
          visiblePlantings(gardenId),
          eq(gardenPlantings.startMethod, 'transplant'),
          isNull(gardenPlantings.bedId),
          isNull(gardenPlantings.trayId),
        ),
      )
      .orderBy(desc(gardenPlantings.createdAt), desc(gardenPlantings.id));
  }

  async listAllForReminders(gardenId: string) {
    return (
      this.db
        .select({
          id: gardenPlantings.id,
          plantId: gardenPlantings.plantId,
          cropId: plants.cropId,
          commonName: plants.commonName,
          species: plants.species,
          cultivar,
          plantType: plants.plantType,
          status: plants.status,
          plannedOn: gardenPlantings.plannedOn,
          plantedOn: gardenPlantings.plantedOn,
          harvestedOn: gardenPlantings.harvestedOn,
          // A variety's own days to maturity move its harvest (#308).
          daysToMaturity: sql<
            number | null
          >`coalesce(${gardenVarieties.daysToMaturity}, ${plants.daysToMaturity})`,
          waterIntervalDays: plants.waterIntervalDays,
          fertilizeIntervalDays: plants.fertilizeIntervalDays,
          bedId: gardenPlantings.bedId,
          bedName: gardenBeds.name,
          // Who looks after the bed (#306): their name, or their email.
          assigneeId: gardenBeds.assigneeId,
          assigneeName: sql<string | null>`coalesce(${users.displayName}, ${users.email})`,
          frostTolerance: plants.frostTolerance,
          growMaxC: plants.growMaxC,
          life: gardenPlantings.life,
          bedSun: gardenBeds.sun,
          bedMulch: gardenBeds.mulch,
          kcInitial: plants.kcInitial,
          kcMid: plants.kcMid,
          kcEnd: plants.kcEnd,
          stageDaysInitial: plants.stageDaysInitial,
          stageDaysDevelopment: plants.stageDaysDevelopment,
          stageDaysMid: plants.stageDaysMid,
          stageDaysLate: plants.stageDaysLate,
          rootstock: gardenPlantings.rootstock,
          namedRootstocks: plants.namedRootstocks,
          rootstockCropCoefficients: plants.rootstockCropCoefficients,
        })
        .from(gardenPlantings)
        .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
        .leftJoin(gardenVarieties, varietyJoin)
        .leftJoin(gardenBeds, eq(gardenPlantings.bedId, gardenBeds.id))
        .leftJoin(users, eq(gardenBeds.assigneeId, users.id))
        // The next season's planned sowings get their Sow tasks too.
        .where(visiblePlantings(gardenId, undefined, true))
        .orderBy(desc(gardenPlantings.createdAt), desc(gardenPlantings.id))
    );
  }

  async clearLayoutForBed(gardenId: string, bedId: string) {
    await this.db
      .update(gardenPlantings)
      .set({ layoutXInches: null, layoutYInches: null, updatedAt: new Date() })
      .where(and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.bedId, bedId)));
  }

  async occupants(bedId: string) {
    return this.db
      .select({
        id: gardenPlantings.id,
        plantId: gardenPlantings.plantId,
        plantType: plants.plantType,
      })
      .from(gardenPlantings)
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .where(eq(gardenPlantings.bedId, bedId));
  }

  async assignLooseTransplants(gardenId: string, trayId: string) {
    await this.db
      .update(gardenPlantings)
      .set({ trayId, updatedAt: new Date() })
      .where(
        and(
          eq(gardenPlantings.gardenId, gardenId),
          eq(gardenPlantings.startMethod, 'transplant'),
          isNull(gardenPlantings.bedId),
          isNull(gardenPlantings.trayId),
        ),
      );
  }

  async listHarvests(gardenId: string) {
    return this.db
      .select({
        plantingId: gardenPlantingHarvests.plantingId,
        harvestedOn: gardenPlantingHarvests.harvestedOn,
        grams: gardenPlantingHarvests.grams,
        count: gardenPlantingHarvests.count,
      })
      .from(gardenPlantingHarvests)
      .innerJoin(gardenPlantings, eq(gardenPlantingHarvests.plantingId, gardenPlantings.id))
      .where(eq(gardenPlantings.gardenId, gardenId))
      .orderBy(gardenPlantingHarvests.harvestedOn);
  }

  /**
   * Record a day's harvest. A second harvest logged for the same day adds to
   * that day's weight and count (picking twice), keeping one row per day.
   */
  async logHarvest(
    plantingId: string,
    harvestedOn: string,
    grams: number | null,
    count: number | null,
  ) {
    const add = (
      column: typeof gardenPlantingHarvests.grams | typeof gardenPlantingHarvests.count,
      incoming: string,
    ) =>
      sql`CASE WHEN excluded.${sql.raw(incoming)} IS NULL THEN ${column}
        ELSE coalesce(${column}, 0) + excluded.${sql.raw(incoming)} END`;
    await this.db
      .insert(gardenPlantingHarvests)
      .values({ plantingId, harvestedOn, grams, count })
      .onConflictDoUpdate({
        target: [gardenPlantingHarvests.plantingId, gardenPlantingHarvests.harvestedOn],
        set: {
          grams: add(gardenPlantingHarvests.grams, 'grams'),
          count: add(gardenPlantingHarvests.count, 'count'),
        },
      });
  }

  /**
   * Every harvest of one season at a property, with its crop.
   *
   * @see ADR 0038
   */
  async listHarvestsForSeason(gardenId: string, seasonYear: number) {
    return this.db
      .select({
        plantingId: gardenPlantingHarvests.plantingId,
        harvestedOn: gardenPlantingHarvests.harvestedOn,
        grams: gardenPlantingHarvests.grams,
        count: gardenPlantingHarvests.count,
        plantId: plants.id,
        cropId: plants.cropId,
        commonName: plants.commonName,
        cultivar,
      })
      .from(gardenPlantingHarvests)
      .innerJoin(gardenPlantings, eq(gardenPlantingHarvests.plantingId, gardenPlantings.id))
      .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, varietyJoin)
      .where(
        and(eq(gardenPlantings.gardenId, gardenId), eq(gardenPlantings.seasonYear, seasonYear)),
      )
      .orderBy(plants.commonName, gardenPlantingHarvests.harvestedOn);
  }

  /** The seasons at a property with any harvest, newest first. */
  async harvestSeasons(gardenId: string): Promise<number[]> {
    const rows = await this.db
      .selectDistinct({ year: gardenPlantings.seasonYear })
      .from(gardenPlantingHarvests)
      .innerJoin(gardenPlantings, eq(gardenPlantingHarvests.plantingId, gardenPlantings.id))
      .where(eq(gardenPlantings.gardenId, gardenId))
      .orderBy(desc(gardenPlantings.seasonYear));
    return rows.map((r) => r.year);
  }

  async deleteHarvest(plantingId: string, harvestedOn: string) {
    await this.db
      .delete(gardenPlantingHarvests)
      .where(
        and(
          eq(gardenPlantingHarvests.plantingId, plantingId),
          eq(gardenPlantingHarvests.harvestedOn, harvestedOn),
        ),
      );
  }

  private async rememberHarvest(plantingId: string, harvestedOn: string) {
    await this.db
      .insert(gardenPlantingHarvests)
      .values({ plantingId, harvestedOn })
      .onConflictDoNothing();
  }
}

import type {
  AreaKind,
  BedStation,
  CropHarvestDto,
  GardenRole,
  HarvestDto,
  HarvestTotalsDto,
  NamedRootstockDto,
  RootstockGrowthDto,
  PlantingCreateDto,
  PlantingDto,
  PlantingListDto,
  PlantingPatchDto,
  PlantingRepeatResultDto,
  PlantStatus,
  PlantType,
  StartMethod,
} from '@hedgerow/shared-types';
import {
  MAX_SUCCESSION_SOWINGS,
  addIsoDateDays,
  diffIsoDateDays,
  type Transaction,
  plantName,
  lifeForPlant,
  placementRefusal,
  plantOutPatch,
  gardenAccess,
} from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { checkedVariety } from '@hedgerow/garden-varieties';
import { domainError, PLANTING_ERRORS } from './domain-error';
import { assertDatePair, plannedOrPlanted, utcToday } from './dates';
import { isAreaKind, toAreaDto, toBedDto, toStation, toTrayDto } from './bed-service';
import type {
  AreaReader,
  BedReader,
  PlantingGardenReader,
  PlantingPlantReader,
  PlantingStore,
  PlantingTrays,
  PlantingWriter,
} from './ports';

/** What {@link PlantingService} reads and writes through, by name. */
export interface PlantingServiceDeps {
  memberships: MembershipReader;
  plants: PlantingPlantReader;
  plantings: PlantingStore;
  beds: BedReader;
  areas: AreaReader;
  trays: PlantingTrays;
  sowing: SowingPlanner;
  /** The property's current season, for planning the next one (ADR 0040). */
  seasons: { currentYear(gardenId: string): Promise<number> };
  /** A succession series is added whole or not at all. */
  transaction: Transaction<{ plantings: PlantingWriter }>;
  /** The property, for its hardiness zone. */
  gardens: PlantingGardenReader;
}

/**
 * Every dependency is required and typed as the slice this service uses: a
 * caller cannot leave out the areas that enforce principle VIII, and a test
 * fake needs only these methods.
 */
export class PlantingService {
  constructor(private readonly deps: PlantingServiceDeps) {}

  /**
   * The season asked for, which must be the current one or the next. The
   * repository is given undefined for the current season, so a property that
   * never closed one keeps its earlier years' annuals.
   */
  private async season(gardenId: string, seasonYear?: number) {
    const current = await this.deps.seasons.currentYear(gardenId);
    const year = seasonYear ?? current;
    if (year !== current && year !== current + 1) throw PLANTING_ERRORS.seasonOutOfRange();
    return { year, current, query: year === current ? undefined : year };
  }

  /**
   * A page of the property's plantings for a season: the current one, or with
   * `seasonYear` the next (ADR 0040).
   */
  async list(
    userId: string,
    gardenId: string,
    {
      page = 1,
      pageSize = 200,
      seasonYear,
    }: { page?: number; pageSize?: number; seasonYear?: number } = {},
  ): Promise<PlantingListDto> {
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) throw PLANTING_ERRORS.gardenNotFound();
    const season = await this.season(gardenId, seasonYear);
    const safePage = Math.max(1, page);
    const safeSize = Math.min(500, Math.max(1, pageSize));
    const [bedRows, result, areaRows, trayRows] = await Promise.all([
      this.deps.beds.listByGarden(gardenId),
      this.deps.plantings.listByGarden(gardenId, safePage, safeSize, season.query),
      this.deps.areas ? this.deps.areas.listByGarden(gardenId) : Promise.resolve([]),
      this.deps.trays ? this.deps.trays.listByGarden(gardenId) : Promise.resolve([]),
    ]);
    const [harvests, garden, varieties] = await Promise.all([
      this.harvestsByPlanting(gardenId),
      this.deps.gardens.getById(gardenId),
      this.deps.plantings.listVarieties(gardenId),
    ]);
    return {
      gardenId,
      myRole: membership.role as GardenRole,
      seasonYear: season.year,
      currentSeasonYear: season.current,
      hardinessZone: garden?.hardinessZone ?? null,
      beds: bedRows.map(toBedDto),
      plantings: result.items.map((row) => ({
        ...toPlantingDto(row),
        harvests: harvests.get(row.id) ?? [],
      })),
      areas: areaRows.map(toAreaDto),
      trays: trayRows.map(toTrayDto),
      varieties,
      page: result.page,
      pageSize: result.pageSize,
      total: result.totalCount,
    };
  }

  async create(
    userId: string,
    gardenId: string,
    dto: PlantingCreateDto,
  ): Promise<{ created: boolean; list: PlantingListDto }> {
    await this.requirePlantingEditor(userId, gardenId);
    if (!dto.plantId) throw PLANTING_ERRORS.plantRequired();
    const plant = await this.deps.plants.getById(dto.plantId);
    if (!plant) throw PLANTING_ERRORS.plantNotFound();
    const season = await this.season(gardenId, dto.seasonYear);
    const dates = plannedOrPlanted(dto.plannedOn ?? null, dto.plantedOn ?? null, utcToday());
    const plannedOn = dates.plannedOn ?? null;
    const plantedOn = dates.plantedOn ?? null;
    const harvestedOn = dto.harvestedOn ?? null;
    assertDatePair(plantedOn, harvestedOn);
    const startMethod = dto.startMethod ?? 'direct_seed';
    const indoorStartedOn = dto.indoorStartedOn ?? null;
    assertIndoorStart(startMethod, indoorStartedOn);
    if (dto.id) {
      const existing = await this.deps.plantings.getById(dto.id);
      if (existing) {
        if (existing.gardenId !== gardenId) throw PLANTING_ERRORS.idInUse();
        return {
          created: false,
          list: await this.list(userId, gardenId, { seasonYear: dto.seasonYear }),
        };
      }
    }
    const varietyId = await this.variety(gardenId, dto.plantId, dto.varietyId);
    const { bedId, trayId } = await this.placeNew(gardenId, dto, startMethod);
    const life = lifeForPlant(plant.plantType, dto.life, plant.perennial);
    await this.assertFits(gardenId, plant, { bedId, trayId }, null);
    // A tree's planted year defaults to this one; nothing else has one unless given.
    const plantedYear =
      dto.plantedYear !== undefined
        ? dto.plantedYear
        : life === 'tree'
          ? new Date().getUTCFullYear()
          : null;

    await this.deps.plantings.insert({
      id: dto.id,
      gardenId,
      plantId: dto.plantId,
      varietyId: varietyId ?? null,
      bedId,
      trayId,
      plannedOn,
      plantedOn,
      harvestedOn,
      startMethod,
      indoorStartedOn,
      clientMutationId: dto.clientMutationId,
      life,
      // A planting added while the next season is shown belongs to it.
      seasonYear: season.query,
      note: dto.note ?? null,
      photo: dto.photo || null,
      plantedYear,
      rootstock: dto.rootstock ?? null,
      yearsToFruit: dto.yearsToFruit ?? null,
      spacingFeet: dto.spacingFeet ?? null,
    });
    return {
      created: true,
      list: await this.list(userId, gardenId, { seasonYear: dto.seasonYear }),
    };
  }

  /**
   * Where a new planting goes: its bed, else its tray, else, for a transplant
   * with neither, an open tray in the property's greenhouse if it has one.
   */
  private async placeNew(
    gardenId: string,
    dto: PlantingCreateDto,
    startMethod: StartMethod,
  ): Promise<{ bedId: string | null; trayId: string | null }> {
    const bedId = dto.bedId ?? null;
    if (bedId) {
      await this.requireBedInGarden(gardenId, bedId);
      return { bedId, trayId: null };
    }
    const trayId = dto.trayId ?? null;
    if (trayId) {
      await this.requireTray(gardenId, trayId);
      return { bedId, trayId };
    }
    if (startMethod !== 'transplant') return { bedId, trayId };
    const greenhouse = await this.deps.areas.findByKind(gardenId, 'greenhouse');
    if (!greenhouse) return { bedId, trayId };
    return { bedId, trayId: (await this.deps.trays.open(gardenId, greenhouse.id, 'Tray')).id };
  }

  async update(
    userId: string,
    gardenId: string,
    plantingId: string,
    dto: PlantingPatchDto,
  ): Promise<PlantingDto> {
    await this.requirePlantingEditor(userId, gardenId);
    const current = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!current) throw PLANTING_ERRORS.plantingNotFound();
    const dates = plannedOrPlanted(dto.plannedOn, dto.plantedOn, utcToday());
    const plantedOn = dates.plantedOn !== undefined ? dates.plantedOn : current.plantedOn;
    const harvestedOn = dto.harvestedOn !== undefined ? dto.harvestedOn : current.harvestedOn;
    assertDatePair(plantedOn, harvestedOn);
    const { bedId, trayId } = await this.placeAsked(gardenId, dto);
    const plant = replacingPlant(current, dto.plantId);
    // A variety belongs to one plant: moving to the catalog's replacement drops it.
    const varietyId =
      dto.varietyId !== undefined
        ? await this.variety(gardenId, plant.id, dto.varietyId)
        : plant.id !== current.plantId && current.varietyId
          ? null
          : undefined;
    await this.assertChangeFits({ gardenId, current, plant, dto, place: { bedId, trayId } });
    const bedChanging = bedId !== undefined && bedId !== current.bedId;
    if (bedChanging || dto.trayId) {
      await this.deps.plantings.clearLayoutCoords(gardenId, plantingId);
    }
    if (dto.harvestedOn === null && current.harvestedOn) {
      await this.deps.plantings.deleteHarvest(plantingId, current.harvestedOn);
    }
    const updated = await this.deps.plantings.update(gardenId, plantingId, {
      plantId: plant.id === current.plantId ? undefined : plant.id,
      varietyId,
      plannedOn: dates.plannedOn,
      plantedOn: dates.plantedOn,
      harvestedOn: dto.harvestedOn,
      bedId,
      trayId,
      clientMutationId: dto.clientMutationId,
      life: dto.life,
      note: dto.note,
      photo: dto.photo,
      plantedYear: dto.plantedYear,
      rootstock: dto.rootstock,
      yearsToFruit: dto.yearsToFruit,
      spacingFeet: dto.spacingFeet,
    });
    if (!updated) throw PLANTING_ERRORS.plantingNotFound();
    const row = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!row) throw PLANTING_ERRORS.plantingNotFound();
    const harvests = await this.harvestsByPlanting(gardenId);
    return { ...toPlantingDto(row), harvests: harvests.get(row.id) ?? [] };
  }

  /**
   * Succession planting: copies of a planting sown at a regular interval after
   * it, in the same season. Each copy keeps the crop and start method (a
   * transplant's indoor start moves with its sow date) and starts without a
   * bed or tray, to be placed when it is sown. With a sowing planner, dates
   * outside the crop's sowing windows and after the last sowing that ripens
   * before frost are left out. The series is added whole or not at all.
   *
   * @param series - `everyWeeks`: weeks between sowings; `until`: the last
   *   day a copy may be sown, `YYYY-MM-DD`.
   * @returns The new list, with how many copies were added and how many dates
   *   fell outside the windows or too late.
   * @throws `NOT_FOUND` for a non-member or an unknown planting; `FORBIDDEN`
   *   for a viewer; `VALIDATION_ERROR` for a planting with no sow date, one
   *   that isn't an annual, no date that fits, or too many sowings.
   * @see ADR 0037
   */
  async repeat(
    userId: string,
    gardenId: string,
    plantingId: string,
    series: { everyWeeks: number; until: string },
  ): Promise<PlantingRepeatResultDto> {
    const { everyWeeks, until } = series;
    const current = await this.repeatable(userId, gardenId, plantingId);
    const plan = await this.planFor(gardenId, current);
    const candidates: string[] = [];
    for (let days = everyWeeks * 7; ; days += everyWeeks * 7) {
      const date = addIsoDateDays(current.plantedOn, days);
      if (date > until) break;
      candidates.push(date);
      // A date years ahead cannot fit 26 sowings in any season's windows.
      if (candidates.length > 52 * 2) throw PLANTING_ERRORS.repeatTooMany(MAX_SUCCESSION_SOWINGS);
    }
    const tooLate = candidates.filter((d) => plan?.lastSowOn != null && d > plan.lastSowOn);
    const inSeason = candidates.filter((d) => !tooLate.includes(d));
    const dates = inSeason.filter((d) => inWindows(d, plan?.windows));
    if (dates.length > MAX_SUCCESSION_SOWINGS) {
      throw PLANTING_ERRORS.repeatTooMany(MAX_SUCCESSION_SOWINGS);
    }
    if (!dates.length) throw PLANTING_ERRORS.repeatNothing(plan?.lastSowOn ?? null);
    const shift = (date: string) => diffIsoDateDays(current.plantedOn, date);
    await this.deps.transaction(async ({ plantings }) => {
      for (const date of dates) {
        await plantings.insert({
          gardenId,
          plantId: current.plantId,
          varietyId: current.varietyId,
          bedId: null,
          trayId: null,
          // Each copy is a sowing still to come (ADR 0040).
          plannedOn: date,
          plantedOn: null,
          harvestedOn: null,
          startMethod: current.startMethod,
          indoorStartedOn: current.indoorStartedOn
            ? addIsoDateDays(current.indoorStartedOn, shift(date))
            : null,
          life: current.life,
          seasonYear: current.seasonYear,
        });
      }
    });
    return {
      list: await this.list(userId, gardenId),
      added: dates.length,
      outOfWindow: inSeason.length - dates.length,
      tooLate: tooLate.length,
      lastSowOn: plan?.lastSowOn ?? null,
    };
  }

  /** The last sowing of this planting's crop that ripens before frost, to suggest an end. */
  async repeatPlan(
    userId: string,
    gardenId: string,
    plantingId: string,
  ): Promise<{ lastSowOn: string | null }> {
    const current = await this.repeatable(userId, gardenId, plantingId);
    return { lastSowOn: (await this.planFor(gardenId, current))?.lastSowOn ?? null };
  }

  private async repeatable(userId: string, gardenId: string, plantingId: string) {
    await this.requirePlantingEditor(userId, gardenId);
    const current = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!current) throw PLANTING_ERRORS.plantingNotFound();
    // A series counts from the first sowing, done or still planned.
    const sowOn = current.plantedOn ?? current.plannedOn;
    if (!sowOn) throw PLANTING_ERRORS.repeatNeedsSowDate();
    if (current.life !== 'annual') throw PLANTING_ERRORS.repeatAnnualsOnly();
    return { ...current, plantedOn: sowOn };
  }

  private planFor(
    gardenId: string,
    current: { plantId: string; startMethod: string; plantedOn: string },
  ) {
    return this.deps.sowing.plan(gardenId, current.plantId, current.startMethod, current.plantedOn);
  }

  /**
   * Log a harvest from a planting. A second one on the same day adds to it.
   *
   * @param harvest - `harvestedOn` is `YYYY-MM-DD`; `grams` and `count` are
   *   each optional.
   * @returns The planting with its harvests.
   * @throws `NOT_FOUND` for a non-member or an unknown planting; `FORBIDDEN`
   *   for a viewer; `VALIDATION_ERROR` for a harvest before the planting.
   * @see ADR 0038
   */
  async logHarvest(
    userId: string,
    gardenId: string,
    plantingId: string,
    harvest: { harvestedOn: string; grams?: number | null; count?: number | null },
  ): Promise<PlantingDto> {
    await this.requirePlantingEditor(userId, gardenId);
    const current = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!current) throw PLANTING_ERRORS.plantingNotFound();
    if (current.plantedOn && harvest.harvestedOn < current.plantedOn) {
      throw PLANTING_ERRORS.harvestBeforePlanted();
    }
    await this.deps.plantings.logHarvest(
      plantingId,
      harvest.harvestedOn,
      harvest.grams ?? null,
      harvest.count ?? null,
    );
    return this.plantingWithHarvests(gardenId, plantingId);
  }

  /** Remove one day's harvest; a planting marked harvested that day is no longer. */
  async deleteHarvest(
    userId: string,
    gardenId: string,
    plantingId: string,
    harvestedOn: string,
  ): Promise<PlantingDto> {
    await this.requirePlantingEditor(userId, gardenId);
    const current = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!current) throw PLANTING_ERRORS.plantingNotFound();
    await this.deps.plantings.deleteHarvest(plantingId, harvestedOn);
    if (current.harvestedOn === harvestedOn) {
      await this.deps.plantings.update(gardenId, plantingId, { harvestedOn: null });
    }
    return this.plantingWithHarvests(gardenId, plantingId);
  }

  /**
   * A season's harvests at a property, by crop with totals. Any member may
   * read them.
   *
   * @param seasonYear - When left out, the latest season with any harvests, or
   *   this year when there are none.
   * @throws `NOT_FOUND` for a non-member.
   * @see ADR 0038
   */
  async harvestTotals(
    userId: string,
    gardenId: string,
    seasonYear?: number,
  ): Promise<HarvestTotalsDto> {
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) throw PLANTING_ERRORS.gardenNotFound();
    const seasons = await this.deps.plantings.harvestSeasons(gardenId);
    const year = seasonYear ?? seasons[0] ?? new Date().getFullYear();
    const crops = new Map<string, CropHarvestDto>();
    for (const row of await this.deps.plantings.listHarvestsForSeason(gardenId, year)) {
      const key = row.cropId ?? row.plantId;
      const crop = crops.get(key) ?? { name: row.commonName, grams: 0, count: 0, harvests: [] };
      crop.grams += row.grams ?? 0;
      crop.count += row.count ?? 0;
      crop.harvests.push({
        plantingId: row.plantingId,
        plantName: plantName(row),
        harvestedOn: row.harvestedOn,
        grams: row.grams ?? null,
        count: row.count ?? null,
      });
      crops.set(key, crop);
    }
    return {
      seasonYear: year,
      seasons,
      crops: [...crops.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  private async plantingWithHarvests(gardenId: string, plantingId: string): Promise<PlantingDto> {
    const row = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!row) throw PLANTING_ERRORS.plantingNotFound();
    const harvests = await this.harvestsByPlanting(gardenId);
    return { ...toPlantingDto(row), harvests: harvests.get(row.id) ?? [] };
  }

  async remove(userId: string, gardenId: string, plantingId: string): Promise<void> {
    await this.requirePlantingEditor(userId, gardenId);
    const deleted = await this.deps.plantings.delete(gardenId, plantingId);
    if (!deleted) throw PLANTING_ERRORS.plantingNotFound();
  }

  async listUnplacedTransplants(
    userId: string,
    gardenId: string,
  ): Promise<{ myRole: GardenRole; plantings: ReturnType<typeof toLayoutPlanting>[] }> {
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) throw PLANTING_ERRORS.gardenNotFound();
    const rows = await this.deps.plantings.listUnplacedTransplants(gardenId);
    return {
      myRole: membership.role as GardenRole,
      plantings: rows.map(toLayoutPlanting),
    };
  }

  /** The property's own variety for a planting of this plant; see {@link checkedVariety}. */
  private variety(gardenId: string, plantId: string, varietyId: string | null | undefined) {
    return checkedVariety(
      (g, id) => this.deps.plantings.findVariety(g, id),
      { gardenId, plantId },
      varietyId,
    );
  }

  private async requirePlantingEditor(userId: string, gardenId: string) {
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      PLANTING_ERRORS.viewerPlantings,
    );
  }

  /**
   * The bed and tray an update asks for, checked to be the property's: a bed
   * takes it out of its tray, and a tray out of its bed. Undefined leaves one as it is.
   */
  private async placeAsked(
    gardenId: string,
    dto: Pick<PlantingPatchDto, 'bedId' | 'trayId'>,
  ): Promise<{ bedId: string | null | undefined; trayId: string | null | undefined }> {
    if (dto.bedId) {
      await this.requireBedInGarden(gardenId, dto.bedId);
      return plantOutPatch(dto.bedId);
    }
    if (dto.trayId) {
      await this.requireTray(gardenId, dto.trayId);
      return { bedId: null, trayId: dto.trayId };
    }
    return { bedId: dto.bedId, trayId: dto.trayId };
  }

  /**
   * Checks a planting that moves, or that moves to a new plant, against where
   * it will be. Nothing else is checked: a catalog update may change what a bed
   * accepts, and a planting already there is flagged on the plan, never blocked.
   */
  private async assertChangeFits(change: {
    gardenId: string;
    current: { id: string; plantId: string; bedId: string | null; trayId?: string | null };
    plant: { id: string; plantType: string };
    dto: Pick<PlantingPatchDto, 'bedId' | 'trayId'>;
    place: { bedId: string | null | undefined; trayId: string | null | undefined };
  }) {
    const { current, dto, place } = change;
    const moving =
      (dto.bedId && dto.bedId !== current.bedId) || (dto.trayId && dto.trayId !== current.trayId);
    if (!moving && change.plant.id === current.plantId) return;
    await this.assertFits(
      change.gardenId,
      change.plant,
      {
        bedId: place.bedId !== undefined ? place.bedId : current.bedId,
        trayId: place.trayId !== undefined ? place.trayId : (current.trayId ?? null),
      },
      current.id,
    );
  }

  private async requireBedInGarden(gardenId: string, bedId: string) {
    const bed = await this.deps.beds.getInGarden(gardenId, bedId);
    if (!bed) throw PLANTING_ERRORS.bedNotFound();
  }

  private async requireTray(gardenId: string, trayId: string) {
    const tray = await this.deps.trays.getInGarden(gardenId, trayId);
    if (!tray) throw domainError('NOT_FOUND', 'Tray not found');
  }

  private async assertFits(
    gardenId: string,
    plant: { id: string; plantType: string },
    { bedId, trayId }: { bedId: string | null; trayId: string | null },
    plantingId: string | null,
  ) {
    let area: AreaKind = 'vegetable';
    let occupants: { id: string; plantType: string }[] = [];
    let station: BedStation | null = null;
    if (trayId) {
      area = 'greenhouse';
    } else if (bedId) {
      const bed = await this.deps.beds.getInGarden(gardenId, bedId);
      if (!bed) throw PLANTING_ERRORS.bedNotFound();
      station = toStation(bed.station);
      // The bed's area decides what it takes; its station only says whether
      // it is a tree bed (one tree) or a row.
      const row = await this.deps.areas.getById(bed.areaId);
      area = row && isAreaKind(row.kind) ? row.kind : 'vegetable';
      occupants = (await this.deps.plantings.occupants(bedId)).filter(
        (row) => row.id !== plantingId,
      );
    }
    // With no bed yet, a planting must be one a vegetable garden takes.
    const reason = placementRefusal(area, plant.plantType, occupants, station);
    if (reason) throw domainError('VALIDATION_ERROR', reason);
  }

  private async harvestsByPlanting(gardenId: string) {
    const map = new Map<string, HarvestDto[]>();
    for (const row of await this.deps.plantings.listHarvests(gardenId)) {
      const list = map.get(row.plantingId) ?? [];
      list.push({
        harvestedOn: row.harvestedOn,
        grams: row.grams ?? null,
        count: row.count ?? null,
      });
      map.set(row.plantingId, list);
    }
    return map;
  }
}

/**
 * The plant a planting is to be: its own, or the replacement the catalog offers
 * for it once retired (#426).
 *
 * @throws `VALIDATION_ERROR` for any other plant.
 */
function replacingPlant(
  current: {
    plantId: string;
    plantType: string;
    replacementId?: string | null;
    replacementPlantType?: string | null;
  },
  plantId: string | undefined,
): { id: string; plantType: string } {
  if (plantId === undefined || plantId === current.plantId) {
    return { id: current.plantId, plantType: current.plantType };
  }
  if (plantId !== current.replacementId || !current.replacementPlantType) {
    throw domainError(
      'VALIDATION_ERROR',
      'A planting can only move to the plant the catalog offers in place of a retired one',
    );
  }
  return { id: plantId, plantType: current.replacementPlantType };
}

function toPlantingDto(row: {
  id: string;
  plantId: string;
  varietyId?: string | null;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  status: string;
  replacementId?: string | null;
  replacementCommonName?: string | null;
  replacementCultivar?: string | null;
  plannedOn?: string | null;
  plantedOn: string | null;
  harvestedOn: string | null;
  bedId: string | null;
  trayId?: string | null;
  startMethod?: string;
  indoorStartedOn?: string | null;
  life?: string;
  seasonYear?: number;
  note?: string | null;
  photo?: string | null;
  plantedYear?: number | null;
  rootstock?: string | null;
  namedRootstocks?: NamedRootstockDto[] | null;
  zoneMin?: number | null;
  rootstockGrowth?: RootstockGrowthDto | null;
  yearsToFruit?: number | null;
  spacingFeet?: number | null;
  createdAt: Date;
  updatedAt: Date;
}): PlantingDto {
  const life = row.life === 'perennial' || row.life === 'tree' ? row.life : 'annual';
  return {
    id: row.id,
    plantId: row.plantId,
    commonName: row.commonName,
    species: row.species,
    cultivar: row.cultivar,
    plantType: row.plantType as PlantType,
    status: row.status as PlantStatus,
    varietyId: row.varietyId ?? null,
    replacement:
      row.replacementId && row.replacementCommonName
        ? {
            id: row.replacementId,
            commonName: row.replacementCommonName,
            cultivar: row.replacementCultivar ?? null,
          }
        : null,
    plannedOn: row.plannedOn ?? null,
    plantedOn: row.plantedOn,
    harvestedOn: row.harvestedOn,
    bedId: row.bedId,
    trayId: row.trayId ?? null,
    startMethod: (row.startMethod ?? 'direct_seed') as StartMethod,
    indoorStartedOn: row.indoorStartedOn ?? null,
    life,
    seasonYear: row.seasonYear,
    note: row.note ?? null,
    photo: row.photo ?? null,
    plantedYear: row.plantedYear ?? null,
    rootstock: row.rootstock ?? null,
    namedRootstocks: row.namedRootstocks ?? null,
    ...(life === 'tree'
      ? { zoneMin: row.zoneMin ?? null, rootstockGrowth: row.rootstockGrowth ?? null }
      : {}),
    yearsToFruit: row.yearsToFruit ?? null,
    spacingFeet: row.spacingFeet ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toLayoutPlanting(row: {
  id: string;
  plantId: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  status: string;
  bedId: string | null;
  spacingInches: number | null;
  startMethod?: string;
  indoorStartedOn?: string | null;
  layoutXInches?: number | null;
  layoutYInches?: number | null;
  waterIntervalDays?: number | null;
  fertilizeIntervalDays?: number | null;
}) {
  return {
    id: row.id,
    plantId: row.plantId,
    commonName: row.commonName,
    species: row.species,
    cultivar: row.cultivar,
    plantType: row.plantType as PlantType,
    status: row.status as PlantStatus,
    bedId: row.bedId,
    spacingInches: row.spacingInches,
    startMethod: (row.startMethod ?? 'transplant') as StartMethod,
    indoorStartedOn: row.indoorStartedOn ?? null,
    waterIntervalDays: row.waterIntervalDays ?? null,
    fertilizeIntervalDays: row.fertilizeIntervalDays ?? null,
    placement:
      row.bedId != null && row.layoutXInches != null && row.layoutYInches != null
        ? {
            plantingId: row.id,
            bedId: row.bedId,
            xInches: row.layoutXInches,
            yInches: row.layoutYInches,
          }
        : null,
  };
}

/** Where a sowing series may land: the crop's sowing windows and its last useful sowing. */
export interface SowingPlanner {
  plan(
    gardenId: string,
    plantId: string,
    startMethod: string,
    firstSowOn: string,
  ): Promise<{ windows: { from: string; to: string }[]; lastSowOn: string | null } | null>;
}

/** Inside one of the windows; with no windows known, any date is. */
function inWindows(date: string, windows: { from: string; to: string }[] | undefined): boolean {
  return !windows?.length || windows.some((w) => w.from <= date && date <= w.to);
}

/** A transplant needs the day it was started indoors; a direct seeding has none. */
function assertIndoorStart(startMethod: StartMethod, indoorStartedOn: string | null) {
  if (startMethod === 'transplant' && !indoorStartedOn) throw PLANTING_ERRORS.indoorStartRequired();
  if (startMethod === 'direct_seed' && indoorStartedOn)
    throw PLANTING_ERRORS.indoorStartForbidden();
}

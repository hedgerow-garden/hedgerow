import type {
  CalendarDto,
  CalendarEntryDto,
  CalendarWindowsDto,
  FrostRelativeWeeksDto,
  GardenRole,
  GrowingGuidanceDto,
  MonthDayDto,
  PlantStatus,
  PlantType,
} from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import {
  allowsPlant,
  homeFor,
  lifeForPlant,
  gardenAccess,
  localDateOf,
} from '@hedgerow/shared-types';
import { CALENDAR_ERRORS } from './domain-error';
import type {
  AreaKinds,
  CalendarEntries,
  CalendarGardenReader,
  CalendarPlantReader,
  EntryRow,
  GuidanceRow,
  SeasonPort,
} from './ports';
import { overlapsThisWeek } from './this-week';
import {
  computeWindows,
  seasonYear as windowYear,
  sowingPlan,
  windowsAvailable,
  type SowingPlan,
  type WarmClimate,
} from './windows';

/** What {@link CalendarService} reads and writes through, by name. */
export interface CalendarServiceDeps {
  gardens: CalendarGardenReader;
  memberships: MembershipReader;
  plants: CalendarPlantReader;
  entries: CalendarEntries;
  areas: AreaKinds;
  seasons: SeasonPort;
}

/**
 * Every dependency is required and typed as the slice this service uses, so
 * a caller cannot leave out the areas that enforce principle VIII, and a
 * test fake needs only these methods.
 */
export class CalendarService {
  constructor(private readonly deps: CalendarServiceDeps) {}

  /** The season asked for, which must be the current one or the next. */
  private async season(gardenId: string, seasonYear?: number) {
    const current = await this.deps.seasons.currentYear(gardenId);
    const year = seasonYear ?? current;
    if (year !== current && year !== current + 1) throw CALENDAR_ERRORS.seasonOutOfRange();
    return { year, current, query: year === current ? undefined : year };
  }

  /**
   * A page of the property's calendar for a season: the current one, or with
   * `seasonYear` the next.
   */
  async list(
    userId: string,
    gardenId: string,
    {
      page = 1,
      pageSize = 100,
      today = new Date(),
      seasonYear,
    }: { page?: number; pageSize?: number; today?: Date; seasonYear?: number } = {},
  ): Promise<CalendarDto> {
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) throw CALENDAR_ERRORS.gardenNotFound();
    const garden = await this.deps.gardens.getById(gardenId);
    if (!garden) throw CALENDAR_ERRORS.gardenNotFound();

    const safePage = Math.max(1, page);
    const safeSize = Math.min(200, Math.max(1, pageSize));
    const lastFrost = pair(garden.lastFrostMonth, garden.lastFrostDay);
    const firstFrost = pair(garden.firstFrostMonth, garden.firstFrostDay);
    const monthlyMeanC = garden.monthlyMeanC ?? null;
    const available = windowsAvailable({ lastFrost, firstFrost }, monthlyMeanC);
    const season = await this.season(gardenId, seasonYear);
    // Next season's windows fall a year after this one's.
    const year = windowYear({ lastFrost, firstFrost }, today) + (season.year - season.current);
    const result = await this.deps.entries.listByGarden(gardenId, safePage, safeSize, season.query);

    return {
      gardenId: garden.id,
      myRole: membership.role as GardenRole,
      windowsAvailable: available,
      hardinessZone: garden.hardinessZone,
      lastFrost,
      firstFrost,
      entries: result.items.map((row) =>
        toEntry(row, {
          gardenZone: garden.hardinessZone,
          lastFrost,
          firstFrost,
          year,
          monthlyMeanC,
        }),
      ),
      seasonYear: season.year,
      currentSeasonYear: season.current,
      page: result.page,
      pageSize: result.pageSize,
      total: result.totalCount,
    };
  }

  /**
   * A check for "can sow now" at a property the member belongs to: whether a
   * crop's indoor start, sowing, planting, or fall sowing window there is
   * open in the week from `asOf` (the member's local date).
   *
   * @param options - `fromSeed` leaves out planting out, which starts from a
   *   seedling, not a packet.
   */
  async sowableNow(
    userId: string,
    gardenId: string,
    asOf: Date,
    options: { fromSeed?: boolean } = {},
  ): Promise<(row: GuidanceRow) => boolean> {
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) throw CALENDAR_ERRORS.gardenNotFound();
    const garden = await this.deps.gardens.getById(gardenId);
    if (!garden) throw CALENDAR_ERRORS.gardenNotFound();
    const frost = {
      lastFrost: pair(garden.lastFrostMonth, garden.lastFrostDay),
      firstFrost: pair(garden.firstFrostMonth, garden.firstFrostDay),
    };
    const monthlyMeanC = garden.monthlyMeanC ?? null;
    const year = windowYear(frost, asOf);
    return (row) => {
      const w = computeWindows({
        frost,
        guidance: guidanceFromRow(row, garden.hardinessZone),
        daysToMaturity: row.daysToMaturity,
        year,
        warm: warmClimate(row, monthlyMeanC),
      });
      const transplant = options.fromSeed ? null : w.transplant;
      return overlapsThisWeek([w.indoorStart, w.outdoorSow, transplant, w.fallSow], asOf);
    };
  }

  /**
   * Where a sowing series of a crop may land at a property, for the season of
   * its first sowing. The caller has checked the member's access.
   *
   * @param firstSowOn - The first sowing, `YYYY-MM-DD`.
   * @returns `null` when the property or the crop is gone.
   * @see ADR 0037
   */
  async sowingPlanFor(
    gardenId: string,
    plantId: string,
    startMethod: string,
    firstSowOn: string,
  ): Promise<SowingPlan | null> {
    const garden = await this.deps.gardens.getById(gardenId);
    const plant = await this.deps.plants.getById(plantId);
    if (!garden || !plant) return null;
    const frost = {
      lastFrost: pair(garden.lastFrostMonth, garden.lastFrostDay),
      firstFrost: pair(garden.firstFrostMonth, garden.firstFrostDay),
    };
    return sowingPlan({
      frost,
      guidance: guidanceFromRow(plant, garden.hardinessZone),
      daysToMaturity: plant.daysToMaturity,
      frostTender: plant.frostTolerance === 'tender',
      startMethod,
      year: windowYear(frost, localDateOf(firstSowOn)),
      warm: warmClimate(plant, garden.monthlyMeanC ?? null),
    });
  }

  /**
   * Plans a crop for the season: a planting with no bed and no date, which
   * Bed View offers to place. A crop already planned or planted there is left
   * as it is.
   *
   * @param seasonYear - This season or the next; the current one when left out.
   * @returns `created` is `false` when the crop was already there.
   * @throws `NOT_FOUND` for a non-member or an unknown plant; `FORBIDDEN` for a
   *   viewer; `VALIDATION_ERROR` when no area takes the plant or the season is
   *   out of range.
   * @see ADR 0040
   */
  async add(
    userId: string,
    gardenId: string,
    plantId: string,
    seasonYear?: number,
  ): Promise<{ created: boolean; calendar: CalendarDto }> {
    await this.requireEditor(userId, gardenId);
    const plant = await this.deps.plants.getById(plantId);
    if (!plant) throw CALENDAR_ERRORS.plantNotFound();
    // A property takes a plant when one of its areas does; vegetable is implied.
    if (!allowsPlant('vegetable', plant.plantType)) {
      const home = homeFor(plant.plantType);
      if (!(await this.deps.areas.hasKind(gardenId, home)))
        throw CALENDAR_ERRORS.areaRequired(home);
    }
    const season = await this.season(gardenId, seasonYear);
    const { created } = await this.deps.entries.addPlanned(
      gardenId,
      plantId,
      lifeForPlant(plant.plantType, null, plant.perennial),
      season.query,
    );
    const calendar = await this.list(userId, gardenId, { seasonYear });
    return { created, calendar };
  }

  /** Takes a crop's unplaced, planned plantings off the season. */
  async remove(
    userId: string,
    gardenId: string,
    plantId: string,
    seasonYear?: number,
  ): Promise<void> {
    await this.requireEditor(userId, gardenId);
    const season = await this.season(gardenId, seasonYear);
    await this.deps.entries.removePlanned(gardenId, plantId, season.query);
  }

  private async requireEditor(userId: string, gardenId: string) {
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      CALENDAR_ERRORS.viewerForbidden,
    );
  }
}

/** The property's climate and the season year a calendar entry's windows are worked out for. */
interface EntryClimate {
  gardenZone: number | null;
  lastFrost: MonthDayDto | null;
  firstFrost: MonthDayDto | null;
  year: number;
  monthlyMeanC: number[] | null;
}

function toEntry(
  row: EntryRow,
  { gardenZone, lastFrost, firstFrost, year, monthlyMeanC }: EntryClimate,
): CalendarEntryDto {
  const guidance = guidanceFromRow(row, gardenZone);
  const windows: CalendarWindowsDto = computeWindows({
    frost: { lastFrost, firstFrost },
    guidance,
    daysToMaturity: row.daysToMaturity,
    year,
    warm: warmClimate(row, monthlyMeanC),
  });
  return {
    plantId: row.plantId,
    commonName: row.commonName,
    species: row.species,
    cultivar: row.cultivar,
    plantType: row.plantType as PlantType,
    status: row.status as PlantStatus,
    zoneMin: row.zoneMin,
    zoneMax: row.zoneMax,
    zoneMismatch: zoneMismatch(gardenZone, row.zoneMin, row.zoneMax),
    windows,
    planned: row.planned ?? true,
    planted: row.planted ?? false,
  };
}

function warmClimate(row: GuidanceRow, monthlyMeanC: number[] | null): WarmClimate {
  const sowingTemperature =
    row.growMinC != null && row.growMaxC != null
      ? { minC: row.growMinC, maxC: row.growMaxC, minSoilC: row.sowSoilMinC ?? null }
      : null;
  return { monthlyMeanC, sowingTemperature };
}

/**
 * A fall sowing whose plants cannot live through the garden's winter is left
 * out (its minZone is warmer than the garden's zone). With no zone set, it shows.
 */
function guidanceFromRow(row: GuidanceRow, gardenZone: number | null): GrowingGuidanceDto {
  const tooCold =
    row.fallSowMinZone != null && gardenZone != null && gardenZone < row.fallSowMinZone;
  return {
    indoorStart: triplet(row.indoorFrostAnchor, row.indoorWeeksEarliest, row.indoorWeeksLatest),
    outdoorSow: triplet(row.sowFrostAnchor, row.sowWeeksEarliest, row.sowWeeksLatest),
    transplant: triplet(
      row.transplantFrostAnchor,
      row.transplantWeeksEarliest,
      row.transplantWeeksLatest,
    ),
    fallSow: tooCold
      ? null
      : triplet('first', row.fallSowWeeksEarliest ?? null, row.fallSowWeeksLatest ?? null),
  };
}

function triplet(
  anchor: string | null,
  earliest: number | null,
  latest: number | null,
): FrostRelativeWeeksDto | null {
  if (anchor !== 'last' && anchor !== 'first') return null;
  if (earliest == null || latest == null) return null;
  return { frostAnchor: anchor, weeksEarliest: earliest, weeksLatest: latest };
}

function zoneMismatch(gardenZone: number | null, zoneMin: number, zoneMax: number): boolean | null {
  if (gardenZone == null) return null;
  return !(zoneMin <= gardenZone && gardenZone <= zoneMax);
}

function pair(month: number | null, day: number | null): MonthDayDto | null {
  if (month == null || day == null) return null;
  return { month, day };
}

import type { GardenRole, MonthDayDto } from './garden';
import type { PlantStatus, PlantType } from './plant';

export type FrostAnchor = 'last' | 'first';

export interface SeasonalWindowDto {
  earliest: MonthDayDto;
  latest: MonthDayDto;
  wrapsYear: boolean;
}

export interface FrostRelativeWeeksDto {
  frostAnchor: FrostAnchor;
  weeksEarliest: number;
  weeksLatest: number;
  /**
   * The coldest USDA hardiness zone where the sowing works, for a fall sowing
   * whose plants must live through the winter. Absent where any zone will do.
   */
  minZone?: number;
}

export interface GrowingGuidanceDto {
  indoorStart: FrostRelativeWeeksDto | null;
  outdoorSow: FrostRelativeWeeksDto | null;
  transplant: FrostRelativeWeeksDto | null;
  /** A second outdoor sowing for a fall crop, counted from the first frost. */
  fallSow: FrostRelativeWeeksDto | null;
}

export interface CalendarWindowsDto {
  indoorStart: SeasonalWindowDto | null;
  outdoorSow: SeasonalWindowDto | null;
  transplant: SeasonalWindowDto | null;
  fallSow: SeasonalWindowDto | null;
  harvest: SeasonalWindowDto | null;
}

export interface CalendarEntryDto {
  plantId: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: PlantType;
  status: PlantStatus;
  zoneMin: number;
  zoneMax: number;
  zoneMismatch: boolean | null;
  windows: CalendarWindowsDto;
  /**
   * Has a planned planting this season: not in the ground yet.
   *
   * @see ADR 0040
   */
  planned: boolean;
  /** Has a planting in the ground this season. */
  planted: boolean;
}

export interface CalendarDto {
  gardenId: string;
  myRole: GardenRole;
  windowsAvailable: boolean;
  hardinessZone: number | null;
  lastFrost: MonthDayDto | null;
  firstFrost: MonthDayDto | null;
  entries: CalendarEntryDto[];
  /**
   * The season shown: the current one or the next.
   *
   * @see ADR 0040
   */
  seasonYear?: number;
  currentSeasonYear?: number;
  page: number;
  pageSize: number;
  total: number;
}

export interface CalendarAddDto {
  plantId: string;
  /** The season to plan it in: the current one (default) or the next. */
  seasonYear?: number;
}

/**
 * A month averaging this or warmer seldom sees a frost night.
 *
 * @see ADR 0025
 */
export const FROST_RARE_MEAN_C = 7;

/**
 * Frost is rare here: twelve monthly mean temperatures, the coldest at least
 * {@link FROST_RARE_MEAN_C}. Where this holds and there are no frost dates,
 * sowing windows follow the monthly temperatures instead.
 * ponytail: one threshold on the coldest month; a frost-night count per year
 * from the same daily data would be more exact.
 *
 * @param monthlyMeanC - Mean daily temperature in each month, January first,
 *   °C; null, undefined, or fewer than twelve months is not frost-rare.
 * @see ADR 0025
 */
export function frostRare(monthlyMeanC: readonly number[] | null | undefined): boolean {
  return monthlyMeanC?.length === 12 && Math.min(...monthlyMeanC) >= FROST_RARE_MEAN_C;
}

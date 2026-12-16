// What the planting calendar reads and writes, in its own words (ADR 0057).
// The API passes repositories that fit; this library never names one.
import type { AreaKind } from '@hedgerow/shared-types';

/** A property's climate: what the windows are worked out from. */
export interface CalendarGarden {
  id: string;
  hardinessZone: number | null;
  lastFrostMonth: number | null;
  lastFrostDay: number | null;
  firstFrostMonth: number | null;
  firstFrostDay: number | null;
  /** Twelve monthly mean temperatures, January first; `null` when not looked up. */
  monthlyMeanC?: number[] | null;
}

/** Finds a property's climate. */
export interface CalendarGardenReader {
  /** @returns `null` when there is no such property. */
  getById(id: string): Promise<CalendarGarden | null>;
}

/** A crop's sowing guidance as the catalog stores it. */
export interface GuidanceRow {
  daysToMaturity: number | null;
  indoorFrostAnchor: string | null;
  indoorWeeksEarliest: number | null;
  indoorWeeksLatest: number | null;
  sowFrostAnchor: string | null;
  sowWeeksEarliest: number | null;
  sowWeeksLatest: number | null;
  transplantFrostAnchor: string | null;
  transplantWeeksEarliest: number | null;
  transplantWeeksLatest: number | null;
  fallSowWeeksEarliest?: number | null;
  fallSowWeeksLatest?: number | null;
  fallSowMinZone?: number | null;
  growMinC?: number | null;
  growMaxC?: number | null;
  sowSoilMinC?: number | null;
}

/** A catalog plant: its guidance and what decides its home and life. */
export interface CalendarPlant extends GuidanceRow {
  plantType: string;
  perennial: boolean;
  frostTolerance: string | null;
}

/** Finds a catalog plant. */
export interface CalendarPlantReader {
  /** @returns `null` when there is no such plant. */
  getById(id: string): Promise<CalendarPlant | null>;
}

/** One crop on a season's calendar. */
export interface EntryRow extends GuidanceRow {
  plantId: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  status: string;
  zoneMin: number;
  zoneMax: number;
  planned?: boolean;
  planted?: boolean;
}

/**
 * A season's calendar: one row per crop with a planting, planned or planted.
 * Where a method takes `seasonYear`, leaving it out means the current season.
 */
export interface CalendarEntries {
  listByGarden(
    gardenId: string,
    page: number,
    pageSize: number,
    seasonYear?: number,
  ): Promise<{ items: EntryRow[]; totalCount: number; page: number; pageSize: number }>;
  /** @returns `created` is `false` when the crop already had a planting there. */
  addPlanned(
    gardenId: string,
    plantId: string,
    life: 'annual' | 'perennial' | 'tree',
    seasonYear?: number,
  ): Promise<{ created: boolean }>;
  /** Removes the crop's planned plantings that are not in a bed or tray. */
  removePlanned(gardenId: string, plantId: string, seasonYear?: number): Promise<void>;
}

/** Whether a property has an area of a kind. */
export interface AreaKinds {
  hasKind(gardenId: string, kind: AreaKind): Promise<boolean>;
}

/**
 * The property's current season, for planning the next one.
 *
 * @see ADR 0040
 */
export interface SeasonPort {
  currentYear(gardenId: string): Promise<number>;
}

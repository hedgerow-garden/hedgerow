import type { PlaceCandidateDto, PlaceLookupDto, PlaceScope } from '@hedgerow/shared-types';

export interface MonthDay {
  month: number;
  day: number;
}

export interface ClimateFacts {
  hardinessZone: number | null;
  lastFrost: MonthDay | null;
  firstFrost: MonthDay | null;
  /** Mean daily temperature in each month, January first, °C; null when unknown. */
  monthlyMeanC: number[] | null;
  /** Dates frost passes in 9 years out of 10; only with both median frost dates. */
  frostRisk?: FrostRisk | null;
}

/**
 * The 1-in-10 frost dates: a frost after `lateLastFrost` comes in one spring
 * in ten, and one before `earlyFirstFrost` in one autumn in ten.
 */
export interface FrostRisk {
  lateLastFrost: MonthDay;
  earlyFirstFrost: MonthDay;
}

export interface PlaceLookup {
  /**
   * @param scope - `street` keeps street addresses only; `area` takes any
   *   place, such as a village, to centre the pin map on.
   * @throws {@link PlaceLookupError} when nothing usable was found or the
   *   service did not answer.
   */
  lookup(query: string, scope?: PlaceScope): Promise<PlaceLookupDto>;
  /**
   * The place for a point pinned on the map, named after what is around it.
   *
   * @throws {@link PlaceLookupError} `SERVICE_UNAVAILABLE` when the service did
   *   not answer.
   */
  atPin(latitude: number, longitude: number): Promise<PlaceCandidateDto>;
}

export interface ClimateLookup {
  lookup(place: PlaceCandidateDto): Promise<ClimateFacts>;
}

/** A day's reference evapotranspiration (FAO-56) and rain, in millimetres. */
export interface DayWater {
  et0Mm: number;
  rainMm: number;
}

export interface WaterOutlook {
  /**
   * Evapotranspiration and rain by day, from 30 days before `asOf` to 6 days
   * after.
   *
   * @param latitude - In degrees.
   * @param longitude - In degrees.
   * @param asOf - The day, `YYYY-MM-DD`.
   * @returns Keyed by `YYYY-MM-DD`; `null` when the weather cannot be read.
   */
  daily(
    latitude: number,
    longitude: number,
    asOf: string,
  ): Promise<Record<string, DayWater> | null>;
}

/** A day's forecast low and high, in °C. */
export interface DayTemperatures {
  minC: number;
  maxC: number;
}

export interface TemperatureOutlook {
  /**
   * Forecast lows and highs by day, from `asOf` for a few days.
   *
   * @param latitude - In degrees.
   * @param longitude - In degrees.
   * @param asOf - The first day, `YYYY-MM-DD`.
   * @returns Keyed by `YYYY-MM-DD`; `null` when the forecast cannot be read.
   */
  daily(
    latitude: number,
    longitude: number,
    asOf: string,
  ): Promise<Record<string, DayTemperatures> | null>;
}

/**
 * A place lookup that failed: the address is not usable (`VALIDATION_ERROR`) or
 * the service did not answer (`SERVICE_UNAVAILABLE`). Its message is safe to
 * show.
 */
export class PlaceLookupError extends Error {
  readonly code: 'VALIDATION_ERROR' | 'SERVICE_UNAVAILABLE';

  constructor(code: 'VALIDATION_ERROR' | 'SERVICE_UNAVAILABLE', message: string) {
    super(message);
    this.name = 'PlaceLookupError';
    this.code = code;
  }
}

export const STREET_ADDRESS_MESSAGE =
  'Type a street address. A city, region, or country is not a garden site.';
export const PLACE_NOT_FOUND_MESSAGE = 'That address could not be found';
export const PLACE_UNAVAILABLE_MESSAGE =
  'Place lookup is unavailable. Try again when you are online.';

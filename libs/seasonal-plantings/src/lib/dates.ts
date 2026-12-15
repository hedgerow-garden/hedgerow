import { addIsoDateDays, isIsoDate } from '@hedgerow/shared-types';
import { PLANTING_ERRORS } from './domain-error';

/**
 * Checks a planting's planted and harvested dates. Either may be absent.
 *
 * @throws `VALIDATION_ERROR` unless each is a real `YYYY-MM-DD` date and the
 *   harvest is not before the planting.
 */
export function assertDatePair(
  plantedOn: string | null | undefined,
  harvestedOn: string | null | undefined,
): void {
  if (plantedOn != null && !isIsoDate(plantedOn)) {
    throw PLANTING_ERRORS.dateInvalid();
  }
  if (harvestedOn != null && !isIsoDate(harvestedOn)) {
    throw PLANTING_ERRORS.dateInvalid();
  }
  if (plantedOn && harvestedOn && harvestedOn < plantedOn) {
    throw PLANTING_ERRORS.harvestBeforePlanted();
  }
}

/**
 * Today in UTC, as the server sees it.
 *
 * @returns `YYYY-MM-DD`.
 */
export function utcToday(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * A planting's planned and planted dates. `plantedOn` is only a day it really
 * happened, so a planted date more than a day after `today` is taken as the
 * plan: an older client, or an edit queued offline before planned dates
 * existed, still sends future sowings there. ponytail: "more than a day"
 * allows for the member's time zone being ahead of UTC.
 *
 * @param today - The server's date, `YYYY-MM-DD`.
 * @throws `VALIDATION_ERROR` when `plannedOn` is not a real date.
 * @see ADR 0040
 */
export function plannedOrPlanted(
  plannedOn: string | null | undefined,
  plantedOn: string | null | undefined,
  today: string,
): { plannedOn: string | null | undefined; plantedOn: string | null | undefined } {
  if (plannedOn != null && !isIsoDate(plannedOn)) throw PLANTING_ERRORS.dateInvalid();
  if (plantedOn && isIsoDate(plantedOn) && plantedOn > addIsoDateDays(today, 1)) {
    return { plannedOn: plantedOn, plantedOn: null };
  }
  return { plannedOn, plantedOn };
}

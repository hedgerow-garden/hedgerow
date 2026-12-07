import { PLANTING_ERRORS } from './domain-error';

/**
 * Whether `value` is a real calendar date written `YYYY-MM-DD`: `2026-02-30`
 * is not.
 */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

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
  if (plantedOn && isIsoDate(plantedOn) && plantedOn > addDays(today, 1)) {
    return { plannedOn: plantedOn, plantedOn: null };
  }
  return { plannedOn, plantedOn };
}

/**
 * Whole days from one day to another.
 *
 * @param from - A day, `YYYY-MM-DD`.
 * @param to - A day, `YYYY-MM-DD`.
 * @returns Negative when `to` is earlier.
 */
export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * A day moved by whole days.
 *
 * @param isoDate - A day, `YYYY-MM-DD`.
 * @param days - Days to move; negative moves back.
 * @returns The moved day, `YYYY-MM-DD`.
 */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

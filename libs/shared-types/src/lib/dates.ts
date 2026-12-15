const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/**
 * Whether `value` is a real calendar date written `YYYY-MM-DD`: `2026-02-30`
 * is not.
 */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

/**
 * A day moved by whole days, in UTC so a clock change never shifts it.
 *
 * @param iso - A day, `YYYY-MM-DD`.
 * @param days - Days to move; negative moves back.
 * @returns The moved day, `YYYY-MM-DD`.
 */
export function addIsoDateDays(iso: string, days: number): string {
  return new Date(utcMs(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Whole days from one day to another.
 *
 * @param from - A day, `YYYY-MM-DD`.
 * @param to - A day, `YYYY-MM-DD`.
 * @returns Negative when `to` is earlier.
 */
export function diffIsoDateDays(from: string, to: string): number {
  return Math.round((utcMs(to) - utcMs(from)) / DAY_MS);
}

function utcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d);
}

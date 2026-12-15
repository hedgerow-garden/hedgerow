const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Year, month (1–12), and day of a `YYYY-MM-DD` string, by position. */
function parts(iso: string): { y: number; m: number; d: number } {
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) };
}

/**
 * Whether `value` is a real calendar date written `YYYY-MM-DD`: `2026-02-30`
 * is not, and nor is anything but a string, such as a query parameter given
 * twice, which arrives as an array.
 */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const { y, m, d } = parts(value);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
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
  const { y, m, d } = parts(iso);
  return Date.UTC(y, m - 1, d);
}

/**
 * A day as a `Date` at local midnight, for code that counts in the member's
 * own days.
 *
 * @param iso - A day, `YYYY-MM-DD`.
 */
export function localDateOf(iso: string): Date {
  const { y, m, d } = parts(iso);
  return new Date(y, m - 1, d);
}

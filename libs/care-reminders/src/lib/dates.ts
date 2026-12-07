const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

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
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcDate(dt);
}

/**
 * Whole days from one day to another.
 *
 * @param from - A day, `YYYY-MM-DD`.
 * @param to - A day, `YYYY-MM-DD`.
 * @returns Negative when `to` is earlier.
 */
export function diffIsoDateDays(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = Date.UTC(fy!, fm! - 1, fd);
  const end = Date.UTC(ty!, tm! - 1, td);
  return Math.floor((end - start) / 86_400_000);
}

function formatUtcDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

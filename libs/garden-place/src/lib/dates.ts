/**
 * A calendar day moved by whole days, in UTC so it never shifts with the time zone.
 *
 * @param iso - A day, `YYYY-MM-DD`.
 * @param days - Days to move; negative moves back.
 * @returns The moved day, `YYYY-MM-DD`.
 */
export function shiftIsoDate(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days));
  return date.toISOString().slice(0, 10);
}

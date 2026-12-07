export type PlantingLife = 'annual' | 'perennial' | 'tree';

/**
 * Whether a planting belongs to the open season: a perennial or tree always
 * does, an annual only in its own year. Every planting does when no year is
 * open.
 */
export function plantingIsCurrent(
  life: PlantingLife,
  seasonYear: number,
  openYear: number | null,
): boolean {
  if (life !== 'annual') return true;
  if (openYear == null) return true;
  return seasonYear === openYear;
}

/** The year a season close closes, and the year it opens. */
export function nextOpenYear(openYear: number): { closedYear: number; openYear: number } {
  return { closedYear: openYear, openYear: openYear + 1 };
}

/**
 * Whether a planting carries over when its season closes: perennials and trees
 * do, annuals stay in their year.
 */
export function survivesSeasonClose(life: PlantingLife): boolean {
  return life !== 'annual';
}

/**
 * Last season's annuals in beds to offer to plant again: one per bed and plant,
 * in the order given.
 */
export function plantAgainRows<
  T extends { plantId: string; bedId: string | null; life: PlantingLife },
>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (row.life !== 'annual' || !row.bedId) continue;
    const key = `${row.bedId}:${row.plantId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

import type { SoilPhDto, SoilTestDto } from '@hedgerow/shared-types';

/**
 * The soil test that speaks for a bed: its own, or else its area's.
 *
 * @returns `null` when neither has one.
 * @see ADR 0033
 */
export function testForBed(
  bed: { soilTest?: SoilTestDto | null; areaId?: string | null },
  areaTests: readonly SoilTestDto[] = [],
): SoilTestDto | null {
  return bed.soilTest ?? areaTests.find((t) => bed.areaId && t.areaId === bed.areaId) ?? null;
}

/**
 * A bed's area's latest soil test, with the area's name, which applies while
 * the bed has no test of its own.
 *
 * @returns `null` when the bed is in no area, or its area has no test.
 * @see ADR 0033
 */
export function areaSoilTestFor(
  bed: { areaId?: string | null },
  areas: readonly { id: string; name: string }[],
  areaTests: readonly SoilTestDto[] = [],
): { name: string; test: SoilTestDto } | null {
  const area = bed.areaId ? areas.find((a) => a.id === bed.areaId) : undefined;
  const test = area && areaTests.find((t) => t.areaId === area.id);
  return area && test ? { name: area.name, test } : null;
}

/** Below this, a garden soil benefits from compost; 3–5% is the usual target. */
export const LOW_ORGANIC_MATTER_PCT = 3;
/** Soil changes slowly; extension services advise a new test every 2–3 years. */
export const RETEST_AFTER_YEARS = 3;

const ph = (value: number) => value.toFixed(1);

/**
 * Advice when the tested pH where a plant grows is outside the crop's range.
 * Direction only, no rates: those depend on texture and buffer pH, so the
 * lab's recommendation wins.
 *
 * @returns `null` when the pH is in range, or the pH or range is unknown.
 * @see ADR 0033
 */
export function phAdvice(
  name: string,
  bedPh: number | null | undefined,
  range: SoilPhDto | null | undefined,
): string | null {
  if (bedPh == null || !range) return null;
  if (bedPh >= range.min && bedPh <= range.max) return null;
  const fix = bedPh < range.min ? 'raise it with lime' : 'lower it with sulfur over a season';
  return `${name} needs pH ${ph(range.min)}–${ph(range.max)}; the soil here tested ${ph(bedPh)}: ${fix}`;
}

const NUTRIENTS = [
  ['nitrogen', 'Nitrogen'],
  ['phosphorus', 'Phosphorus'],
  ['potassium', 'Potassium'],
] as const;

/** Notes on an area's or a bed's latest test, for its panel. */
export function soilTestNotes(test: SoilTestDto, today: string): string[] {
  const notes: string[] = [];
  if (test.organicMatterPct != null && test.organicMatterPct < LOW_ORGANIC_MATTER_PCT) {
    notes.push(
      `Organic matter is ${test.organicMatterPct}%: work in compost each year to raise it toward 3–5%.`,
    );
  }
  const low = NUTRIENTS.filter(([key]) => test[key] === 'low').map(([, label]) => label);
  if (low.length) {
    const what = low.join(' and ').replace(/ and (?=.* and )/, ', ');
    const verb = low.length === 1 ? 'is' : 'are';
    notes.push(
      `${what} ${verb} low: ${test.recommendations ? 'follow the lab’s recommendation' : 'ask the lab or your extension office how much to add'}.`,
    );
  }
  const years = (Date.parse(today) - Date.parse(test.testedOn)) / (365.25 * 86_400_000);
  if (years >= RETEST_AFTER_YEARS) {
    notes.push(
      `Tested ${Math.floor(years)} years ago: soil changes, so test again every 2–3 years.`,
    );
  }
  return notes;
}

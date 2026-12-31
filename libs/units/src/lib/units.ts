import type { Units } from '@hedgerow/shared-types';

/**
 * Lengths, temperatures, and weights as a member types and reads them, in
 * their chosen units. The app stores inches, degrees Celsius, and grams.
 */

export const INCHES_PER_FOOT = 12;

/** Feet shown in number inputs, on half-foot steps (8, 4.5), never hundredths. */
function inchesToFeetInput(inches: number): number {
  return Math.round((inches / INCHES_PER_FOOT) * 2) / 2;
}

function feetToInches(feet: string | number): number {
  const n = typeof feet === 'number' ? feet : Number.parseFloat(feet);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * INCHES_PER_FOOT);
}

const CM_PER_INCH = 2.54;
const FEET_PER_METRE = 1 / 0.3048;

/** The unit a plan length is typed and shown in. */
export function lengthUnit(units: Units): 'ft' | 'm' {
  return units === 'metric' ? 'm' : 'ft';
}

/**
 * Input step for a plan length.
 *
 * @returns 0.5 (half feet) in imperial units, or 0.01 (centimetres) in metric.
 */
export function lengthStep(units: Units): number {
  return units === 'metric' ? 0.01 : 0.5;
}

/**
 * A stored length as the member types it.
 *
 * @param inches - The stored length, in inches.
 * @returns Feet on half-foot steps, or metres to the centimetre.
 */
export function lengthInput(inches: number, units: Units): number {
  if (units === 'imperial') return inchesToFeetInput(inches);
  return Math.round(inches * CM_PER_INCH) / 100;
}

/**
 * A typed plan length as stored.
 *
 * @param value - Feet or metres, as typed.
 * @returns Whole inches; 0 when `value` is not a number.
 */
export function inchesFromInput(value: string | number, units: Units): number {
  if (units === 'imperial') return feetToInches(value);
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(n) ? Math.round((n * 100) / CM_PER_INCH) : 0;
}

/**
 * A typed plan length re-expressed after the member switches units.
 *
 * @param value - The length as typed in `from` units: feet or metres.
 * @returns The same length in `to` units, rounded as {@link lengthInput} rounds.
 */
export function convertLength(value: number, from: Units, to: Units): number {
  return from === to ? value : lengthInput(inchesFromInput(value, from), to);
}

/**
 * A plan length with its unit: "4.5 ft" or "1.37 m".
 *
 * @param inches - The stored length, in inches.
 */
export function formatLength(inches: number, units: Units): string {
  return `${lengthInput(inches, units)} ${lengthUnit(units)}`;
}

/**
 * A temperature in the member's units, to the degree: "16 °C" or "61 °F".
 *
 * @param celsius - The temperature, in degrees Celsius.
 */
export function formatTemperature(celsius: number, units: Units): string {
  return units === 'metric'
    ? `${Math.round(celsius)} °C`
    : `${Math.round((celsius * 9) / 5 + 32)} °F`;
}

/**
 * A temperature range in the member's units: "10–35 °C" or "50–95 °F".
 *
 * @param minC - The low end, in degrees Celsius.
 * @param maxC - The high end, in degrees Celsius.
 */
export function formatTemperatureRange(minC: number, maxC: number, units: Units): string {
  const [low] = formatTemperature(minC, units).split(' ');
  return `${low}–${formatTemperature(maxC, units)}`;
}

/**
 * A plant's spacing: "12 in" or "30 cm".
 *
 * @param inches - The spacing, in inches.
 */
export function formatSpacing(inches: number, units: Units): string {
  return units === 'metric' ? `${Math.round(inches * CM_PER_INCH)} cm` : `${inches} in`;
}

/**
 * A tree's mature height range: "2.4–4.3 m" or "8–14 ft".
 *
 * @param metres - The range, in metres; a single value where min and max agree.
 */
export function formatHeightRange(metres: { min: number; max: number }, units: Units): string {
  const show = (m: number) =>
    units === 'metric' ? String(Math.round(m * 10) / 10) : String(Math.round(m * FEET_PER_METRE));
  const [low, high] = [show(metres.min), show(metres.max)];
  return `${low === high ? low : `${low}–${high}`} ${units === 'metric' ? 'm' : 'ft'}`;
}

/**
 * A tree's spacing as the member types it.
 *
 * @param feet - The stored spacing, in whole feet.
 * @returns Feet, or metres to a tenth.
 */
export function treeSpacingInput(feet: number, units: Units): number {
  return units === 'metric' ? Math.round((feet / FEET_PER_METRE) * 10) / 10 : feet;
}

/**
 * A typed tree spacing as stored.
 *
 * @param value - Feet or metres, as typed.
 * @returns Whole feet; 0 when `value` is not a number.
 */
export function feetFromTreeSpacing(value: string | number, units: Units): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(units === 'metric' ? n * FEET_PER_METRE : n);
}

/**
 * A bed's size on the plan: "8 × 4 ft", or "8 × 4 ft · 30°" with an orientation.
 *
 * @param lengthInches - The bed's length, in inches.
 * @param widthInches - The bed's width, in inches.
 * @param orientation - Degrees of rotation; left out of the text when undefined.
 */
export function formatPlanSize(
  lengthInches: number,
  widthInches: number,
  orientation?: number,
  units: Units = 'imperial',
): string {
  const size = `${lengthInput(lengthInches, units)} × ${lengthInput(widthInches, units)} ${lengthUnit(units)}`;
  if (orientation === undefined) return size;
  return `${size} · ${orientation}°`;
}

const GRAMS_PER_POUND = 453.59237;

/**
 * The unit a harvest weight is typed in: pounds or kilograms.
 *
 * @see ADR 0038
 */
export function weightUnit(units: Units): 'lb' | 'kg' {
  return units === 'metric' ? 'kg' : 'lb';
}

/**
 * A typed harvest weight as stored.
 *
 * @param value - Pounds or kilograms, as typed; `null` or `''` when blank.
 * @returns Whole grams; `null` when blank, not a number, or negative.
 */
export function gramsFromInput(value: string | number | null, units: Units): number | null {
  if (value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(units === 'metric' ? n * 1000 : n * GRAMS_PER_POUND);
}

/**
 * A harvest weight as a number in {@link weightUnit}, for a spreadsheet:
 * kilograms exactly, or pounds to the hundredth.
 *
 * @param grams - The stored weight, in grams.
 */
export function weightValue(grams: number, units: Units): number {
  if (units === 'metric') return grams / 1000;
  return Math.round((grams / GRAMS_PER_POUND) * 100) / 100;
}

/**
 * A harvest weight: "2.4 lb" or "6 oz"; "1.2 kg" or "450 g".
 *
 * @param grams - The stored weight, in grams.
 */
export function formatWeight(grams: number, units: Units): string {
  if (units === 'metric') {
    return grams >= 1000 ? `${Math.round(grams / 100) / 10} kg` : `${grams} g`;
  }
  const pounds = grams / GRAMS_PER_POUND;
  return pounds >= 1 ? `${Math.round(pounds * 10) / 10} lb` : `${Math.round(pounds * 16)} oz`;
}

/**
 * A weight of seed, in grams whatever the member's units, as seed packets
 * give it: "0.3 g" to the tenth below 10 g, then whole grams.
 *
 * @param grams - At least 0; anything under 0.05 g reads "0.1 g", the
 *   smallest amount worth weighing out.
 */
export function formatSeedGrams(grams: number): string {
  if (grams >= 10) return `${Math.round(grams)} g`;
  return `${Math.max(0.1, Math.round(grams * 10) / 10).toFixed(1)} g`;
}

/**
 * A count of seeds per gram, or a range of them: "2,500" or "710–1,100".
 *
 * @param range - Seeds per gram, as the catalog gives them.
 */
export function formatSeedsPerGram(range: { min: number; max: number }): string {
  const count = (n: number) => n.toLocaleString('en-US');
  return range.min === range.max ? count(range.min) : `${count(range.min)}–${count(range.max)}`;
}

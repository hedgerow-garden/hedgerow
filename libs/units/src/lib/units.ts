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

/** Input step for a plan length: half feet, or centimetres. */
export function lengthStep(units: Units): number {
  return units === 'metric' ? 0.01 : 0.5;
}

/** A stored length as typed: feet on half-foot steps, or metres to the centimetre. */
export function lengthInput(inches: number, units: Units): number {
  if (units === 'imperial') return inchesToFeetInput(inches);
  return Math.round(inches * CM_PER_INCH) / 100;
}

/** A typed plan length (feet or metres) in whole inches; 0 when it is not a number. */
export function inchesFromInput(value: string | number, units: Units): number {
  if (units === 'imperial') return feetToInches(value);
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(n) ? Math.round((n * 100) / CM_PER_INCH) : 0;
}

/** A typed plan length re-expressed after the member switches units. */
export function convertLength(value: number, from: Units, to: Units): number {
  return from === to ? value : lengthInput(inchesFromInput(value, from), to);
}

/** A plan length with its unit: "4.5 ft" or "1.37 m". */
export function formatLength(inches: number, units: Units): string {
  return `${lengthInput(inches, units)} ${lengthUnit(units)}`;
}

/** A temperature in the member's units, to the degree: "16 °C" or "61 °F". */
export function formatTemperature(celsius: number, units: Units): string {
  return units === 'metric'
    ? `${Math.round(celsius)} °C`
    : `${Math.round((celsius * 9) / 5 + 32)} °F`;
}

/** A temperature range in the member's units: "10–35 °C" or "50–95 °F". */
export function formatTemperatureRange(minC: number, maxC: number, units: Units): string {
  const [low] = formatTemperature(minC, units).split(' ');
  return `${low}–${formatTemperature(maxC, units)}`;
}

/** A plant's spacing: "12 in" or "30 cm". */
export function formatSpacing(inches: number, units: Units): string {
  return units === 'metric' ? `${Math.round(inches * CM_PER_INCH)} cm` : `${inches} in`;
}

/** A tree's spacing, stored in whole feet, as typed: feet, or metres to a tenth. */
export function treeSpacingInput(feet: number, units: Units): number {
  return units === 'metric' ? Math.round((feet / FEET_PER_METRE) * 10) / 10 : feet;
}

/** A typed tree spacing (feet or metres) in whole feet; 0 when it is not a number. */
export function feetFromTreeSpacing(value: string | number, units: Units): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(units === 'metric' ? n * FEET_PER_METRE : n);
}

/** A bed's size on the plan: "8 × 4 ft", with its orientation when given ("8 × 4 ft · 30°"). */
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

/** The unit a harvest weight is typed in: pounds or kilograms (ADR 0038). */
export function weightUnit(units: Units): 'lb' | 'kg' {
  return units === 'metric' ? 'kg' : 'lb';
}

/** A typed harvest weight (pounds or kilograms) in whole grams; null when blank or not a number. */
export function gramsFromInput(value: string | number | null, units: Units): number | null {
  if (value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(units === 'metric' ? n * 1000 : n * GRAMS_PER_POUND);
}

/** A harvest weight: "2.4 lb" or "6 oz"; "1.2 kg" or "450 g". */
export function formatWeight(grams: number, units: Units): string {
  if (units === 'metric') {
    return grams >= 1000 ? `${Math.round(grams / 100) / 10} kg` : `${grams} g`;
  }
  const pounds = grams / GRAMS_PER_POUND;
  return pounds >= 1 ? `${Math.round(pounds * 10) / 10} lb` : `${Math.round(pounds * 16)} oz`;
}

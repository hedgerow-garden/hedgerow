import { describe, expect, it } from 'vitest';
import {
  formatHeightRange,
  formatSeedGrams,
  formatSeedsPerGram,
  convertLength,
  formatWeight,
  gramsFromInput,
  weightUnit,
  weightValue,
  feetFromTreeSpacing,
  formatLength,
  formatPlanSize,
  formatSpacing,
  formatTemperature,
  formatTemperatureRange,
  inchesFromInput,
  lengthInput,
  lengthStep,
  lengthUnit,
  treeSpacingInput,
} from './units';

describe('display units', () => {
  it('converts whole feet to inches and back', () => {
    expect(inchesFromInput(8, 'imperial')).toBe(96);
    expect(inchesFromInput(4, 'imperial')).toBe(48);
    expect(lengthInput(96, 'imperial')).toBe(8);
    expect(lengthInput(48, 'imperial')).toBe(4);
  });

  it('rounds fractional feet to integer inches and shows half feet', () => {
    expect(inchesFromInput(3.5, 'imperial')).toBe(42);
    expect(lengthInput(54, 'imperial')).toBe(4.5);
    expect(lengthInput(40, 'imperial')).toBe(3.5);
    expect(inchesFromInput('3.33', 'imperial')).toBe(40);
  });

  it('formats bed size in feet', () => {
    expect(formatPlanSize(96, 48, 0)).toBe('8 × 4 ft · 0°');
    expect(formatPlanSize(48, 24)).toBe('4 × 2 ft');
    expect(formatPlanSize(54, 72, 90)).toBe('4.5 × 6 ft · 90°');
  });

  it('shows and reads plan lengths in metres to the centimetre', () => {
    expect(lengthInput(96, 'metric')).toBe(2.44);
    expect(lengthInput(96, 'imperial')).toBe(8);
    expect(inchesFromInput('2.44', 'metric')).toBe(96);
    expect(inchesFromInput(1, 'metric')).toBe(39);
    expect(inchesFromInput('x', 'metric')).toBe(0);
    expect(inchesFromInput('4.5', 'imperial')).toBe(54);
    expect(lengthUnit('metric')).toBe('m');
    expect(lengthStep('metric')).toBe(0.01);
    expect(lengthStep('imperial')).toBe(0.5);
    expect(formatLength(54, 'imperial')).toBe('4.5 ft');
    expect(formatLength(54, 'metric')).toBe('1.37 m');
    expect(formatPlanSize(96, 48, 90, 'metric')).toBe('2.44 × 1.22 m · 90°');
  });

  it('round-trips any whole-inch length through metres', () => {
    for (let inches = 0; inches <= 2400; inches++) {
      expect(inchesFromInput(lengthInput(inches, 'metric'), 'metric')).toBe(inches);
    }
  });

  it('re-expresses a typed length when the member switches units', () => {
    expect(convertLength(20, 'imperial', 'metric')).toBe(6.1);
    expect(convertLength(6.1, 'metric', 'imperial')).toBe(20);
    expect(convertLength(7, 'metric', 'metric')).toBe(7);
  });

  it('shows temperatures in °C or °F', () => {
    expect(formatTemperature(16, 'metric')).toBe('16 °C');
    expect(formatTemperature(16, 'imperial')).toBe('61 °F');
    expect(formatTemperature(-17.8, 'imperial')).toBe('0 °F');
    expect(formatTemperatureRange(10, 35, 'metric')).toBe('10–35 °C');
    expect(formatTemperatureRange(10, 35, 'imperial')).toBe('50–95 °F');
  });

  it('shows plant spacing in inches or centimetres', () => {
    expect(formatSpacing(12, 'imperial')).toBe('12 in');
    expect(formatSpacing(12, 'metric')).toBe('30 cm');
  });

  it('shows tree spacing, stored in feet, in metres to a tenth', () => {
    expect(treeSpacingInput(15, 'metric')).toBe(4.6);
    expect(treeSpacingInput(15, 'imperial')).toBe(15);
    expect(feetFromTreeSpacing('4.6', 'metric')).toBe(15);
    expect(feetFromTreeSpacing(12, 'imperial')).toBe(12);
    expect(feetFromTreeSpacing('', 'metric')).toBe(0);
  });
});

describe('harvest weights (ADR 0038)', () => {
  it('reads a typed weight in grams, and nothing for a blank or bad one', () => {
    expect(gramsFromInput('2', 'imperial')).toBe(907);
    expect(gramsFromInput(1.5, 'metric')).toBe(1500);
    expect(gramsFromInput('', 'metric')).toBeNull();
    expect(gramsFromInput(null, 'metric')).toBeNull();
    expect(gramsFromInput('lots', 'imperial')).toBeNull();
    expect(gramsFromInput('-1', 'imperial')).toBeNull();
    expect(weightUnit('imperial')).toBe('lb');
    expect(weightUnit('metric')).toBe('kg');
  });

  it('shows pounds or ounces, kilograms or grams', () => {
    expect(formatWeight(1089, 'imperial')).toBe('2.4 lb');
    expect(formatWeight(170, 'imperial')).toBe('6 oz');
    expect(formatWeight(1200, 'metric')).toBe('1.2 kg');
    expect(formatWeight(450, 'metric')).toBe('450 g');
  });

  it('gives a weight as a number of kilograms exactly or pounds to the hundredth', () => {
    expect(weightValue(1234, 'metric')).toBe(1.234);
    expect(weightValue(1089, 'imperial')).toBe(2.4);
    expect(weightValue(170, 'imperial')).toBe(0.37);
  });
});

describe('tree heights (#397)', () => {
  it('shows a height range in metres to a tenth, or in whole feet', () => {
    expect(formatHeightRange({ min: 2.4, max: 4.3 }, 'metric')).toBe('2.4–4.3 m');
    expect(formatHeightRange({ min: 2.4, max: 4.3 }, 'imperial')).toBe('8–14 ft');
    expect(formatHeightRange({ min: 9, max: 9 }, 'metric')).toBe('9 m');
    expect(formatHeightRange({ min: 9, max: 9 }, 'imperial')).toBe('30 ft');
  });
});

describe('seed (#307)', () => {
  it('weighs seed in grams, to the tenth under 10 g, and never below 0.1 g', () => {
    expect(formatSeedGrams(0.303)).toBe('0.3 g');
    expect(formatSeedGrams(0.003)).toBe('0.1 g');
    expect(formatSeedGrams(4)).toBe('4.0 g');
    expect(formatSeedGrams(12.6)).toBe('13 g');
  });

  it('gives seeds per gram as one count or a range, with thousands marked', () => {
    expect(formatSeedsPerGram({ min: 2500, max: 2500 })).toBe('2,500');
    expect(formatSeedsPerGram({ min: 710, max: 1100 })).toBe('710–1,100');
    expect(formatSeedsPerGram({ min: 0.97, max: 3.2 })).toBe('0.97–3.2');
  });
});

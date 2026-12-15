import { describe, expect, it } from 'vitest';
import {
  plantName,
  plantingName,
  rootstockChoice,
  rootstockCropCoefficients,
  rootstockSpacing,
} from './plant';

describe('plantName', () => {
  it('adds the variety, so a crop and its variety read differently', () => {
    expect(plantName({ commonName: 'Tomato', cultivar: 'Cherry' })).toBe('Tomato (Cherry)');
    expect(plantName({ commonName: 'Tomato', cultivar: null })).toBe('Tomato');
  });
});

describe('plantingName', () => {
  it('marks a planting whose plant the catalog no longer offers', () => {
    const okra = { commonName: 'Okra', cultivar: 'Clemson', status: 'active' as const };
    expect(plantingName(okra)).toBe('Okra (Clemson)');
    expect(plantingName({ ...okra, status: 'deprecated' })).toBe(
      'Okra (Clemson) (no longer offered)',
    );
  });
});

describe('rootstockSpacing', () => {
  it('is null for a plant without rootstocks', () => {
    expect(rootstockSpacing({})).toBeNull();
    expect(rootstockSpacing({ dwarfSpacingInches: 94, standardSpacingInches: null })).toEqual({
      dwarf: 94,
      semiDwarf: null,
      standard: null,
    });
  });
});

describe('rootstockChoice', () => {
  const m9 = {
    id: 'm9',
    name: 'M.9',
    sizeClass: 'dwarf' as const,
    sizePercent: null,
    spacingInches: null,
    support: 'always' as const,
    notes: null,
  };
  const apple = { namedRootstocks: [m9] };
  const choose = (name: string) => rootstockChoice(apple, name)!;

  it('reads a recorded name as a named rootstock or a size class, whatever its case', () => {
    expect(choose('m.9')).toEqual({ sizeClass: 'dwarf', named: m9, name: 'M.9' });
    expect(choose(' semi-dwarf ')).toEqual({
      sizeClass: 'semiDwarf',
      named: null,
      name: 'Semi-dwarf',
    });
    expect(rootstockChoice(apple, 'my neighbour’s')).toBeNull();
    expect(rootstockChoice(apple, null)).toBeNull();
  });
});

describe('rootstockCropCoefficients', () => {
  const stageDays = { initial: 20, development: 70, mid: 90, late: 30 };
  const peach = {
    cropCoefficients: { initial: 0.45, mid: 0.95, end: 0.6, stageDays },
    rootstockCropCoefficients: {
      dwarf: { initial: 0.45, mid: 1.05, end: 0.7 },
      standard: { initial: 0.35, mid: 0.8, end: 0.5 },
    },
    namedRootstocks: [
      {
        id: 'lovell',
        name: 'Lovell',
        sizeClass: 'standard' as const,
        sizePercent: null,
        spacingInches: null,
        support: null,
        notes: null,
      },
    ],
  };

  it("uses the rootstock class's coefficients with the crop's growth stages", () => {
    expect(rootstockCropCoefficients(peach, 'Dwarf')).toEqual({
      initial: 0.45,
      mid: 1.05,
      end: 0.7,
      stageDays,
    });
  });

  it('reads a named rootstock as its size class', () => {
    expect(rootstockCropCoefficients(peach, 'Lovell')?.mid).toBe(0.8);
  });

  it("falls back to the crop's own for an unknown, unrecorded, or uncovered rootstock", () => {
    for (const name of [null, 'Seedling from a friend', 'Semi-dwarf']) {
      expect(rootstockCropCoefficients(peach, name)).toBe(peach.cropCoefficients);
    }
    expect(
      rootstockCropCoefficients(
        { cropCoefficients: null, rootstockCropCoefficients: null },
        'Dwarf',
      ),
    ).toBeNull();
  });
});

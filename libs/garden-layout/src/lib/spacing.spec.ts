import { describe, expect, it } from 'vitest';
import {
  fitClearance,
  fitsInBed,
  pairRequiredSpacing,
  placementFits,
  remainingGridCount,
} from './spacing';

describe('spacing helpers', () => {
  it('a plant fits a bed only when the bed is at least its spacing both ways', () => {
    expect(fitsInBed(48, 24, 24)).toBe(true);
    expect(fitsInBed(48, 23, 24)).toBe(false);
    expect(fitsInBed(10, 10, null)).toBe(true);
  });

  it('uses the larger known spacing and skips unknown pairs', () => {
    expect(pairRequiredSpacing(12, 24)).toBe(24);
    expect(pairRequiredSpacing(null, 24)).toBeNull();
  });

  it('uses ceil(s/2) clearance so spacing 5 needs 3 inches from the edge', () => {
    expect(fitClearance(5)).toBe(3);
    expect(fitClearance(24)).toBe(12);
    expect(
      placementFits({ xInches: 12, yInches: 12 }, { lengthInches: 96, widthInches: 48 }, 24),
    ).toBe(true);
    expect(
      placementFits({ xInches: 2, yInches: 12 }, { lengthInches: 96, widthInches: 48 }, 24),
    ).toBe(false);
    expect(
      placementFits({ xInches: 12, yInches: 12 }, { lengthInches: 20, widthInches: 20 }, 24),
    ).toBe(false);
    expect(
      placementFits({ xInches: 1, yInches: 1 }, { lengthInches: 10, widthInches: 10 }, null),
    ).toBe(true);
  });

  it('counts grid spots this spacing can still use', () => {
    expect(remainingGridCount(48, 48, 24, [])).toBe(4);
    expect(remainingGridCount(48, 48, 24, [{ xInches: 12, yInches: 12, spacingInches: 24 }])).toBe(
      3,
    );
    expect(remainingGridCount(10, 10, 24, [])).toBe(0);
  });
});

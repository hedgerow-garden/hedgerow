import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { seedViability } from './viability';

describe('seedViability', () => {
  it('is good from the packed-for season through the last one the seed keeps', () => {
    expect(seedViability(2026, 3, 2026)).toEqual({ status: 'good', goodThrough: 2028 });
    expect(seedViability(2026, 3, 2028)).toEqual({ status: 'good', goodThrough: 2028 });
  });

  it('is old the season after', () => {
    expect(seedViability(2026, 3, 2029)).toEqual({ status: 'old', goodThrough: 2028 });
    expect(seedViability(2025, 1, 2026)).toEqual({ status: 'old', goodThrough: 2025 });
  });

  it('is unknown without a packed-for year or a keeping time', () => {
    expect(seedViability(null, 3, 2026)).toEqual({ status: 'unknown', goodThrough: null });
    expect(seedViability(2026, null, 2026)).toEqual({ status: 'unknown', goodThrough: null });
  });

  it('turns old exactly once, and never back', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2500 }),
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 1900, max: 2600 }),
        (packed, keeps, season) => {
          const now = seedViability(packed, keeps, season).status;
          const next = seedViability(packed, keeps, season + 1).status;
          expect(now === 'old' && next === 'good').toBe(false);
          expect(now).toBe(season < packed + keeps ? 'good' : 'old');
        },
      ),
    );
  });
});

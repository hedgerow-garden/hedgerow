// Property-based tests (fast-check) for planting and harvest dates.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { assertDatePair } from './dates';

/** Any real calendar day from 1900 to 2199, as YYYY-MM-DD. */
const isoDay = fc
  .date({
    min: new Date('1900-01-01T00:00:00Z'),
    max: new Date('2199-12-31T00:00:00Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));

describe('planting dates (properties)', () => {
  it('rejects a harvest before planting, and only then', () => {
    fc.assert(
      fc.property(isoDay, isoDay, (planted, harvested) => {
        if (harvested < planted) {
          expect(() => assertDatePair(planted, harvested)).toThrow();
        } else {
          expect(() => assertDatePair(planted, harvested)).not.toThrow();
        }
      }),
    );
  });

  it('either date alone is always fine', () => {
    fc.assert(
      fc.property(isoDay, fc.constantFrom(null, undefined), (day, missing) => {
        expect(() => assertDatePair(day, missing)).not.toThrow();
        expect(() => assertDatePair(missing, day)).not.toThrow();
      }),
    );
  });
});

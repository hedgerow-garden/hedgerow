// Property-based tests (fast-check) for the place a pinned point becomes (#506).
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { placeCandidateSchema } from '@hedgerow/shared-types';
import { pinPlace } from './pin';

const latitude = fc.double({ min: -90, max: 90, noNaN: true });
const longitude = fc.double({ min: -180, max: 180, noNaN: true });
const near = fc.option(
  fc.record({
    name: fc.string({ maxLength: 400 }),
    postalCode: fc.option(fc.string({ minLength: 1, maxLength: 12 }), { nil: null }),
    countryCode: fc.option(fc.constantFrom('GB', 'US', 'NZ'), { nil: null }),
  }),
  { nil: null },
);

describe('pinned places (properties)', () => {
  it('is a place a property can be saved at, within a metre of the pin, its id the rounded point', () => {
    fc.assert(
      fc.property(latitude, longitude, near, (lat, lon, surroundings) => {
        const place = pinPlace(lat, lon, surroundings);
        expect(placeCandidateSchema.safeParse(place).success).toBe(true);
        expect(Math.abs(place.latitude - lat)).toBeLessThanOrEqual(0.000005 + 1e-9);
        expect(Math.abs(place.longitude - lon)).toBeLessThanOrEqual(0.000005 + 1e-9);
        expect(place.placeId).toBe(
          `pin:${place.latitude.toFixed(5)},${place.longitude.toFixed(5)}`,
        );
      }),
    );
  });
});

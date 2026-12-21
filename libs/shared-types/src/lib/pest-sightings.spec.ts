import { describe, expect, it } from 'vitest';
import {
  gardenPestInputSchema,
  pestSightingCreateSchema,
  pestSightingPatchSchema,
  pestSightingSchema,
} from './pest-sightings';

const sighting = {
  bedId: crypto.randomUUID(),
  pest: { source: 'catalog', id: 'flea-beetles' },
  seenOn: '2026-06-01',
  severity: 'few',
};

describe('pest sighting schemas', () => {
  it('takes a pest only as a catalog or property pest, never free text', () => {
    expect(pestSightingCreateSchema.safeParse(sighting).success).toBe(true);
    expect(
      pestSightingCreateSchema.safeParse({ ...sighting, pest: { source: 'typed', id: 'earwigs' } })
        .success,
    ).toBe(false);
    expect(pestSightingCreateSchema.safeParse({ ...sighting, pest: undefined }).success).toBe(
      false,
    );
  });

  it('takes only a real day and one of the three levels', () => {
    expect(pestSightingCreateSchema.safeParse({ ...sighting, seenOn: '2026-02-30' }).success).toBe(
      false,
    );
    expect(pestSightingCreateSchema.safeParse({ ...sighting, severity: 'awful' }).success).toBe(
      false,
    );
  });

  it('refuses an edit that changes nothing', () => {
    expect(pestSightingPatchSchema.safeParse({}).success).toBe(false);
    expect(pestSightingPatchSchema.safeParse({ note: null }).success).toBe(true);
  });

  it('needs a property pest to have a name and at least one crop, given by id', () => {
    expect(gardenPestInputSchema.safeParse({ name: ' Earwigs ', crops: ['kale'] })).toMatchObject({
      success: true,
      data: { name: 'Earwigs' },
    });
    expect(gardenPestInputSchema.safeParse({ name: ' ', crops: ['kale'] }).success).toBe(false);
    expect(
      gardenPestInputSchema.safeParse({ name: 'Earwigs', crops: ['Kale Leaves'] }).success,
    ).toBe(false);
  });

  it('drops a field a sighting response does not name, so nothing extra leaves the API', () => {
    const answer = {
      id: crypto.randomUUID(),
      bedId: crypto.randomUUID(),
      bedName: 'North bed',
      plantingId: null,
      pest: { source: 'catalog', id: 'flea-beetles', name: 'Flea beetles' },
      seenOn: '2026-06-01',
      severity: 'few',
      note: null,
      recordedBy: 'Sam',
    };
    expect(pestSightingSchema.parse({ ...answer, recordedByUserId: 'secret' })).toEqual(answer);
  });
});

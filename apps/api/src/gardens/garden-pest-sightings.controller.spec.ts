import { describe, expect, it } from 'vitest';
import { gardenPestSchema, pestSightingPatchSchema } from '@hedgerow/shared-types';
import { bedQuery, parseBody } from './garden-pest-sightings.controller';
import { withUniquePestName } from './pest-sighting-service.factory';

describe('pest sighting requests', () => {
  it('answers the first problem with a body as a validation error', () => {
    expect(parseBody(gardenPestSchema, { name: 'Earwigs', crops: ['kale'] })).toEqual({
      name: 'Earwigs',
      crops: ['kale'],
    });
    expect(() => parseBody(gardenPestSchema, { name: 'Earwigs', crops: [] })).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: 'Choose at least one crop it attacks',
      }),
    );
    expect(() => parseBody(pestSightingPatchSchema, {})).toThrow(
      expect.objectContaining({ message: 'Nothing to change' }),
    );
  });

  it('treats a missing or empty ?bedId= as none, and anything but a uuid as no such bed', () => {
    expect(bedQuery(undefined)).toBeUndefined();
    expect(bedQuery('')).toBeUndefined();
    const id = crypto.randomUUID();
    expect(bedQuery(id)).toBe(id);
    expect(() => bedQuery('north')).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND', message: 'Bed not found' }),
    );
  });

  it("answers a duplicate name a racing member wrote first with the service's 409", async () => {
    await expect(withUniquePestName(async () => 'id', 'Earwigs')).resolves.toBe('id');
    const unique = Object.assign(new Error('duplicate key'), { code: '23505' });
    await expect(withUniquePestName(() => Promise.reject(unique), 'Earwigs')).rejects.toMatchObject(
      {
        code: 'CONFLICT',
        message: 'This property already has a pest named Earwigs',
      },
    );
    const other = new Error('connection lost');
    await expect(withUniquePestName(() => Promise.reject(other), 'Earwigs')).rejects.toBe(other);
  });
});

import { describe, expect, it } from 'vitest';
import { bedQuery } from './garden-pest-sightings.controller';
import { withUniquePestName } from './pest-sighting-service.factory';

describe('pest sighting requests', () => {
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

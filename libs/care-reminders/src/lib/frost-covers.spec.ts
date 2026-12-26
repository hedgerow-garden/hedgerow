import { describe, expect, it } from 'vitest';
import type { GardenRole } from '@hedgerow/shared-types';
import { FrostCoverService } from './frost-covers';

function setup(role: GardenRole | null = 'collaborator') {
  const covers = new Set<string>();
  const service = new FrostCoverService(
    { get: async (gardenId) => (role && gardenId === 'g1' ? { role } : null) },
    {
      bedInGarden: async (gardenId, bedId) => gardenId === 'g1' && bedId === 'b1',
      cover: async (bedId, day) => {
        covers.add(`${bedId}|${day}`);
      },
      uncover: async (bedId, day) => {
        covers.delete(`${bedId}|${day}`);
      },
    },
  );
  return { service, covers };
}

describe('FrostCoverService (#315)', () => {
  it('covers a bed for a night, and takes it back', async () => {
    const { service, covers } = setup();
    await service.cover('g1', 'u1', 'b1', '2026-11-18');
    expect([...covers]).toEqual(['b1|2026-11-18']);
    await service.uncover('g1', 'u1', 'b1', '2026-11-18');
    expect(covers.size).toBe(0);
  });

  it('refuses a viewer, a non-member, a bed of another property, and a bad day', async () => {
    await expect(
      setup('viewer').service.cover('g1', 'u1', 'b1', '2026-11-18'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'Viewers cannot mark a bed covered' });
    await expect(setup(null).service.cover('g1', 'u1', 'b1', '2026-11-18')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const { service, covers } = setup();
    await expect(service.cover('g1', 'u1', 'b2', '2026-11-18')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Bed not found',
    });
    await expect(service.uncover('g1', 'u1', 'b1', '18/11/2026')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(covers.size).toBe(0);
  });
});

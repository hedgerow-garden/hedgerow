import { describe, expect, it } from 'vitest';
import type { GardenRole } from '@hedgerow/shared-types';
import { BedAssignmentService } from './bed-assignments';

function setup(role: GardenRole | null = 'collaborator') {
  const assignees = new Map<string, string | null>();
  const members: Record<string, GardenRole | null> = { u1: role, u2: 'viewer' };
  const service = new BedAssignmentService(
    {
      get: async (gardenId, userId) => {
        const memberRole = gardenId === 'g1' ? members[userId] : null;
        return memberRole ? { role: memberRole } : null;
      },
    },
    {
      setAssignee: async (gardenId, bedId, userId) => {
        if (gardenId !== 'g1' || bedId !== 'b1') return false;
        assignees.set(bedId, userId);
        return true;
      },
    },
  );
  return { service, assignees };
}

describe('BedAssignmentService (#306)', () => {
  it('gives a bed to a member, even a viewer, and back to everyone', async () => {
    const { service, assignees } = setup();
    await service.assign('g1', 'u1', 'b1', 'u2');
    expect(assignees.get('b1')).toBe('u2');
    await service.assign('g1', 'u1', 'b1', null);
    expect(assignees.get('b1')).toBeNull();
  });

  it('refuses a viewer, a non-member, a bed of another property, and someone not a member', async () => {
    await expect(setup('viewer').service.assign('g1', 'u1', 'b1', null)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      message: 'Viewers cannot choose who looks after a bed',
    });
    await expect(setup(null).service.assign('g1', 'u1', 'b1', null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const { service, assignees } = setup();
    await expect(service.assign('g1', 'u1', 'b2', null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Bed not found',
    });
    await expect(service.assign('g1', 'u1', 'b1', 'stranger')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Choose a member of this property',
    });
    expect(assignees.size).toBe(0);
  });
});

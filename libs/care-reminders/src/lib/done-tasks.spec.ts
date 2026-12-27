import { describe, expect, it } from 'vitest';
import type { DoneTaskDto } from '@hedgerow/shared-types';
import { DoneTaskService } from './done-tasks';

const watered: DoneTaskDto = {
  kind: 'water',
  commonName: 'Tomato',
  bedName: 'North',
  doneOn: '2026-12-20',
  doneBy: 'Ann',
};

function setup(member = true) {
  const asked: string[] = [];
  const service = new DoneTaskService(
    { get: async () => (member ? { role: 'viewer' } : null) },
    {
      listDone: async (_gardenId, since) => {
        asked.push(since);
        return [watered];
      },
    },
  );
  return { service, asked };
}

describe('DoneTaskService (#306)', () => {
  it('lists the last 30 days of done tasks for any member', async () => {
    const { service, asked } = setup();
    expect(await service.recent('g1', 'u1', '2026-12-26')).toEqual({ items: [watered] });
    expect(asked).toEqual(['2026-11-26']);
  });

  it('refuses a non-member and a bad day', async () => {
    await expect(setup(false).service.recent('g1', 'u1', '2026-12-26')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(setup().service.recent('g1', 'u1', '26/12/2026')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});

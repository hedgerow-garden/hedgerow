import { describe, expect, it } from 'vitest';
import type { DoneTaskDto } from '@hedgerow/shared-types';
import { DONE_LIST_MAX, DoneTaskService } from './done-tasks';

const watered: DoneTaskDto = {
  kind: 'water',
  commonName: 'Tomato',
  bedName: 'North',
  doneOn: '2026-12-20',
  doneBy: 'Ann',
};

function setup(member = true, stored: DoneTaskDto[] = [watered]) {
  const asked: string[] = [];
  const service = new DoneTaskService(
    { get: async () => (member ? { role: 'viewer' } : null) },
    {
      listDone: async (_gardenId, since, limit) => {
        asked.push(since);
        return stored.slice(0, limit);
      },
    },
  );
  return { service, asked };
}

describe('DoneTaskService (#306)', () => {
  it('lists the last 30 days of done tasks for any member', async () => {
    const { service, asked } = setup();
    expect(await service.recent('g1', 'u1', '2026-12-26')).toEqual({
      items: [watered],
      hasMore: false,
    });
    expect(asked).toEqual(['2026-11-26']);
  });

  it('gives the newest tasks up to the most it shows, and says there were more', async () => {
    const many = Array.from({ length: DONE_LIST_MAX + 5 }, () => watered);
    const done = await setup(true, many).service.recent('g1', 'u1', '2026-12-26');
    expect(done.items).toHaveLength(DONE_LIST_MAX);
    expect(done.hasMore).toBe(true);
    const exact = Array.from({ length: DONE_LIST_MAX }, () => watered);
    expect((await setup(true, exact).service.recent('g1', 'u1', '2026-12-26')).hasMore).toBe(false);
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

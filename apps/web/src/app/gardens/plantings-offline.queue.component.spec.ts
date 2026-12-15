import type { PlantingListDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { planting } from './planting.testing';
import { PlantingsOfflineQueue, type QueueItem } from './plantings-offline.queue';

describe('PlantingsOfflineQueue.overlay', () => {
  const queue = new PlantingsOfflineQueue();
  const list = (): PlantingListDto => ({
    gardenId: 'g1',
    myRole: 'owner',
    page: 1,
    pageSize: 100,
    total: 1,
    beds: [],
    plantings: [planting({ id: 'p1', plantId: 'plant-merida', status: 'deprecated' })],
  });
  const update = (body: QueueItem['body']): QueueItem => ({
    key: 'planting:p1',
    kind: 'planting',
    gardenId: 'g1',
    op: 'update',
    body,
    clientMutationId: 'm1',
    updatedAt: 1,
  });

  it('shows a queued move to the replacement as pending on the planting', () => {
    const shown = queue.overlay(list(), [update({ plantId: 'plant-napoli' })]);
    expect(shown.plantings).toEqual([
      expect.objectContaining({ id: 'p1', plantId: 'plant-napoli', sync: 'pending' }),
    ]);
  });

  it('keeps the plant of a queued edit that does not move it', () => {
    const shown = queue.overlay(list(), [update({ note: 'thinned' })]);
    expect(shown.plantings).toEqual([
      expect.objectContaining({ plantId: 'plant-merida', note: 'thinned', sync: 'pending' }),
    ]);
  });
});

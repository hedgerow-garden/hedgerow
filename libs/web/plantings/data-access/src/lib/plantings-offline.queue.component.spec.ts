import type { PlantingListDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { planting } from '../testing';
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

  const item = (over: Partial<QueueItem>): QueueItem => ({
    key: 'planting:p2',
    kind: 'planting',
    gardenId: 'g1',
    op: 'create',
    clientMutationId: 'm2',
    updatedAt: Date.UTC(2026, 4, 1),
    ...over,
  });

  it('clears a field a queued edit sets to null, and keeps the ones it leaves out', () => {
    const base = list();
    base.plantings = [planting({ id: 'p1', bedId: 'b1', plantedOn: '2026-04-01', note: 'kept' })];
    const shown = queue.overlay(base, [update({ bedId: null })]);
    expect(shown.plantings[0]).toEqual(
      expect.objectContaining({ bedId: null, plantedOn: '2026-04-01', note: 'kept' }),
    );
  });

  it('shows a planting made offline from its preview, newest first, and marks a failed one', () => {
    const shown = queue.overlay(list(), [
      item({
        body: { plantId: 'plant-okra', bedId: 'b1' },
        preview: {
          commonName: 'Okra',
          species: 'Abelmoschus esculentus',
          cultivar: null,
          plantType: 'vegetable',
        },
        failedMessage: 'Bed not found',
      }),
    ]);
    expect(shown.plantings[0]).toEqual(
      expect.objectContaining({
        id: 'p2',
        commonName: 'Okra',
        bedId: 'b1',
        startMethod: 'direct_seed',
        status: 'active',
        createdAt: '2026-05-01T00:00:00.000Z',
        sync: 'failed',
        syncMessage: 'Bed not found',
      }),
    );
    expect(shown.plantings.map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('takes out a planting deleted offline', () => {
    const shown = queue.overlay(list(), [
      update(undefined),
      { ...update(undefined), op: 'delete' },
    ]);
    expect(shown.plantings).toEqual([]);
  });

  it('adds a bed made offline, and a bed deleted offline takes its plantings out of it', () => {
    const base = list();
    base.beds = [{ id: 'b1', name: 'North', createdAt: 'x', updatedAt: 'x' }];
    base.plantings = [planting({ id: 'p1', bedId: 'b1' })];
    const shown = queue.overlay(base, [
      item({ key: 'bed:b2', kind: 'bed', body: { name: 'South' } }),
      item({ key: 'bed:b1', kind: 'bed', op: 'delete' }),
    ]);
    expect(shown.beds).toEqual([
      expect.objectContaining({ id: 'b2', name: 'South', sync: 'pending' }),
    ]);
    expect(shown.plantings[0]?.bedId).toBeNull();
  });
});

import type { PlantingListDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { planting } from '../testing';
import { PlantingsOfflineQueue, queuedChange, type QueueItem } from './plantings-offline.queue';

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

  it('shows an edit of a bed made offline on that bed', () => {
    const shown = queue.overlay(list(), [
      item({ key: 'bed:b2', kind: 'bed', body: { name: 'South' }, updatedAt: 1 }),
      item({
        key: 'bed:b2:edit',
        kind: 'bed',
        op: 'update',
        body: { name: 'Herbs' },
        updatedAt: 2,
      }),
    ]);
    expect(shown.beds).toEqual([expect.objectContaining({ id: 'b2', name: 'Herbs' })]);
  });
});

describe('queuedChange', () => {
  const change = (over: Partial<QueueItem>): QueueItem => ({
    key: 'bed:b1',
    kind: 'bed',
    gardenId: 'g1',
    op: 'update',
    clientMutationId: 'm1',
    updatedAt: 1,
    ...over,
  });
  const create = change({
    op: 'create',
    body: { name: 'South', lengthInches: 96, widthInches: 48 },
  });

  it('keeps an edit beside the queued create, not in its place', () => {
    const edit = change({ body: { name: 'Herbs', sun: 'part' }, updatedAt: 2 });
    expect(queuedChange(edit, create, undefined)).toEqual({
      put: { ...edit, key: 'bed:b1:edit' },
      remove: [],
    });
  });

  it('merges a second edit into the first, the later value winning', () => {
    const first = change({ key: 'bed:b1:edit', body: { name: 'Herbs', sun: 'part' } });
    const second = change({ body: { name: 'Salad' }, clientMutationId: 'm2', updatedAt: 2 });
    expect(queuedChange(second, undefined, first).put).toMatchObject({
      key: 'bed:b1:edit',
      body: { name: 'Salad', sun: 'part' },
      clientMutationId: 'm2',
      updatedAt: 2,
    });
  });

  it('moves an edit an older version queued under the entity key into the edit', () => {
    const legacy = change({ body: { name: 'Herbs', sun: 'part' } });
    const result = queuedChange(change({ body: { name: 'Salad' } }), legacy, undefined);
    expect(result.remove).toEqual(['bed:b1']);
    expect(result.put?.body).toEqual({ name: 'Salad', sun: 'part' });
  });

  it('drops the create and its edit when something made offline is deleted', () => {
    expect(queuedChange(change({ op: 'delete' }), create, change({ key: 'bed:b1:edit' }))).toEqual({
      put: null,
      remove: ['bed:b1', 'bed:b1:edit'],
    });
  });

  it('sends a delete in place of a queued edit', () => {
    const del = change({ op: 'delete' });
    expect(queuedChange(del, undefined, change({ key: 'bed:b1:edit' }))).toEqual({
      put: del,
      remove: ['bed:b1:edit'],
    });
  });
});

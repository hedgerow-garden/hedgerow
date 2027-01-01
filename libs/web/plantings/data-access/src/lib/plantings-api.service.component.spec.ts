// Plantings online, offline, and back: the queue that keeps a member's edits
// when the network drops, and the cached list behind it. IndexedDB is not in
// the test browser, so the queue and cache keep their rows in memory here;
// their thin idb wrappers are covered by the offline Playwright tests.
import { afterEach, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { PlantingDto, PlantingListDto } from '@hedgerow/shared-types';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import { planting } from '../testing';
import { GardenLayoutCacheService } from './garden-layout-cache.service';
import { GardenPlantingsCacheService } from './garden-plantings-cache.service';
import { PlantingsApiService } from './plantings-api.service';
import {
  PlantingsOfflineQueue,
  editKeyOf,
  queuedChange,
  type QueueItem,
} from './plantings-offline.queue';

const list = (plantings: PlantingDto[]): PlantingListDto => ({
  gardenId: 'g1',
  myRole: 'owner',
  page: 1,
  pageSize: 200,
  total: plantings.length,
  beds: [],
  plantings,
});

/** The real queue's rules and overlay over rows kept in memory. */
class MemoryQueue extends PlantingsOfflineQueue {
  readonly rows = new Map<string, QueueItem>();
  override async put(row: QueueItem) {
    const change = queuedChange(row, this.rows.get(row.key), this.rows.get(editKeyOf(row.key)));
    for (const key of change.remove) this.rows.delete(key);
    if (change.put) this.rows.set(change.put.key, change.put);
  }
  override async markFailed(key: string, message: string) {
    const row = this.rows.get(key);
    if (row) this.rows.set(key, { ...row, failedMessage: message });
  }
  override async delete(key: string) {
    this.rows.delete(key);
  }
  override async listForGarden(gardenId: string) {
    return [...this.rows.values()]
      .filter((r) => r.gardenId === gardenId)
      .sort((a, b) => a.updatedAt - b.updatedAt);
  }
  override async dropGarden(gardenId: string) {
    for (const [key, row] of this.rows) if (row.gardenId === gardenId) this.rows.delete(key);
  }
}

function setup() {
  const cached = new Map<string, PlantingListDto>();
  const cache = {
    save: async (userId: string, l: PlantingListDto) =>
      void cached.set(`${userId}:${l.gardenId}`, l),
    get: async (userId: string, gardenId: string) => cached.get(`${userId}:${gardenId}`) ?? null,
    delete: async (userId: string, gardenId: string) => void cached.delete(`${userId}:${gardenId}`),
  };
  const queue = new MemoryQueue();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: GardenPlantingsCacheService, useValue: cache },
      { provide: GardenLayoutCacheService, useValue: { delete: async () => undefined } },
      { provide: PlantingsOfflineQueue, useValue: queue },
      { provide: AuthApiService, useValue: { currentUserId: () => 'u1' } },
    ],
  });
  return {
    api: TestBed.inject(PlantingsApiService),
    backend: TestBed.inject(HttpTestingController),
    queue,
    cached,
  };
}

/** Let the service's awaits run until it sends its next request. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const listRequest = (req: { url: string; method: string }) =>
  req.method === 'GET' && req.url === '/api/gardens/g1/plantings';
const offline = { status: 0, statusText: 'Unknown Error' };
const notFound = (req: TestRequest, message: string) =>
  req.flush({ error: { message } }, { status: 404, statusText: 'Not Found' });

const queued = (over: Partial<QueueItem>): QueueItem => ({
  key: 'planting:p1',
  kind: 'planting',
  gardenId: 'g1',
  op: 'update',
  body: { note: 'thinned' },
  clientMutationId: 'm1',
  updatedAt: 1,
  ...over,
});

describe('PlantingsApiService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });

  it('loads the plantings and keeps a copy for offline use', async () => {
    const t = setup();
    const loaded = t.api.list('g1');
    await settle();
    t.backend.expectOne(listRequest).flush(list([planting({ id: 'p1' })]));
    expect((await loaded)?.plantings.map((p) => p.id)).toEqual(['p1']);
    expect(t.cached.get('u1:g1')?.plantings).toHaveLength(1);
  });

  it('sends queued edits when back online, and marks one whose planting is gone', async () => {
    const t = setup();
    await t.queue.put(queued({ key: 'planting:p1', updatedAt: 1 }));
    await t.queue.put(queued({ key: 'planting:p2', updatedAt: 2 }));
    const loaded = t.api.list('g1');
    await settle();
    t.backend.expectOne({ method: 'PATCH', url: '/api/gardens/g1/plantings/p1' }).flush({});
    await settle();
    notFound(
      t.backend.expectOne({ method: 'PATCH', url: '/api/gardens/g1/plantings/p2' }),
      'Planting not found',
    );
    await settle();
    t.backend.expectOne(listRequest).flush(list([planting({ id: 'p2' })]));
    const after = await loaded;
    expect([...t.queue.rows.keys()]).toEqual(['planting:p2:edit']);
    expect(after?.plantings).toEqual([
      expect.objectContaining({ id: 'p2', sync: 'failed', syncMessage: 'Planting not found' }),
    ]);
  });

  it('sends a planting made offline and then edited offline: the create, then the edit', async () => {
    const t = setup();
    await t.queue.put(queued({ op: 'create', body: { plantId: 'plant-okra' }, updatedAt: 1 }));
    await t.queue.put(queued({ body: { plantedOn: '2027-05-01' }, updatedAt: 2 }));
    await t.queue.put(queued({ body: { note: 'thinned' }, updatedAt: 3 }));
    const loaded = t.api.list('g1');
    await settle();
    const create = t.backend.expectOne({ method: 'POST', url: '/api/gardens/g1/plantings' });
    expect(create.request.body).toEqual({ plantId: 'plant-okra' });
    create.flush({});
    await settle();
    const edit = t.backend.expectOne({ method: 'PATCH', url: '/api/gardens/g1/plantings/p1' });
    expect(edit.request.body).toEqual({ plantedOn: '2027-05-01', note: 'thinned' });
    edit.flush({});
    await settle();
    t.backend.expectOne(listRequest).flush(list([planting({ id: 'p1' })]));
    await loaded;
    expect(t.queue.rows.size).toBe(0);
  });

  it('forgets a property that is gone, its copy and its queue', async () => {
    const t = setup();
    t.cached.set('u1:g1', list([planting({ id: 'p1' })]));
    await t.queue.put(queued({ op: 'create', body: { plantId: 'plant-okra' } }));
    const loaded = t.api.list('g1');
    await settle();
    notFound(
      t.backend.expectOne({ method: 'POST', url: '/api/gardens/g1/plantings' }),
      'Garden not found',
    );
    await settle();
    notFound(t.backend.expectOne(listRequest), 'Garden not found');
    expect(await loaded).toBeNull();
    expect(t.cached.size).toBe(0);
    expect(t.queue.rows.size).toBe(0);
  });

  it('keeps a queued edit through a network error, and shows the kept copy with it', async () => {
    const t = setup();
    t.cached.set('u1:g1', list([planting({ id: 'p1', note: null })]));
    await t.queue.put(queued({}));
    const loaded = t.api.list('g1');
    await settle();
    t.backend
      .expectOne({ method: 'PATCH', url: '/api/gardens/g1/plantings/p1' })
      .flush(null, offline);
    await settle();
    t.backend.expectOne(listRequest).flush(null, offline);
    expect((await loaded)?.plantings).toEqual([
      expect.objectContaining({ id: 'p1', note: 'thinned', sync: 'pending' }),
    ]);
    expect(t.queue.rows.size).toBe(1);
  });

  it('passes a network error on when nothing is kept', async () => {
    const t = setup();
    const loaded = t.api.list('g1');
    await settle();
    t.backend.expectOne(listRequest).flush(null, offline);
    await expect(loaded).rejects.toMatchObject({ status: 0 });
  });

  it('reads another season from the server without keeping it, and null when the property is gone', async () => {
    const t = setup();
    const next = t.api.list('g1', 2027);
    t.backend
      .expectOne((req) => listRequest(req) && req.params.get('season') === '2027')
      .flush(list([planting({ id: 'p9' })]));
    expect((await next)?.plantings.map((p) => p.id)).toEqual(['p9']);
    expect(t.cached.size).toBe(0);
    const gone = t.api.list('g1', 2027);
    notFound(t.backend.expectOne(listRequest), 'Garden not found');
    expect(await gone).toBeNull();
  });
});

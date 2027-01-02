// Repository integration tests against a real PostgreSQL (PGlite): care
// done or dismissed per planting, scouting per bed, and pests a property
// marks as not a problem.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { gardenCareEvents, gardenScoutEvents } from '@hedgerow/database';
import { CareEventRepository } from './care-event-repository';
import {
  createTestDb,
  insertBed,
  insertPlant,
  insertPlanting,
  insertProperty,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

describe('CareEventRepository', () => {
  it('records one care event per planting, kind, and day; later actions replace earlier ones', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const plant = await insertPlant(t.db);
    const planting = await insertPlanting(t.db, {
      gardenId: garden.id,
      plantId: plant.id,
      plantedOn: '2026-04-01',
    });
    const care = new CareEventRepository(t.db);
    await care.upsertEvent({
      plantingId: planting.id,
      kind: 'water',
      occurrenceOn: '2026-05-01',
      action: 'completed',
    });
    await care.upsertEvent({
      plantingId: planting.id,
      kind: 'water',
      occurrenceOn: '2026-05-01',
      action: 'dismissed',
    });
    await care.upsertEvent({
      plantingId: planting.id,
      kind: 'fertilize',
      occurrenceOn: '2026-05-01',
      action: 'completed',
    });
    expect((await care.listForGarden(garden.id)).length).toBe(2);
    await care.deleteEvent(planting.id, 'water', '2026-05-01');
    expect((await care.listForGarden(garden.id)).map((e) => e.kind)).toEqual(['fertilize']);
  });

  it('records a bed’s scouting once per day, and only lists the property’s beds (ADR 0046)', async () => {
    const owner = await insertUser(t.db);
    const bedIn = (gardenId: string) => insertBed(t.db, gardenId, { name: 'Scout bed' });
    const garden = await insertProperty(t.db, owner.id);
    const other = await insertProperty(t.db, owner.id);
    const bed = await bedIn(garden.id);
    const care = new CareEventRepository(t.db);
    await care.upsertScout(bed.id, '2026-06-01', 'completed');
    await care.upsertScout(bed.id, '2026-06-01', 'dismissed');
    await care.upsertScout(bed.id, '2026-06-08', 'completed');
    await care.upsertScout((await bedIn(other.id)).id, '2026-06-01', 'completed');
    expect((await care.listScoutsForGarden(garden.id)).map((e) => e.occurrenceOn).sort()).toEqual([
      '2026-06-01',
      '2026-06-08',
    ]);
    await care.deleteScout(bed.id, '2026-06-08');
    expect(await care.listScoutsForGarden(garden.id)).toEqual([
      { bedId: bed.id, occurrenceOn: '2026-06-01' },
    ]);
  });

  it('lists the tasks done since a day, newest first, with who did each (#306)', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const bed = await insertBed(t.db, garden.id, { name: 'Done bed' });
    const plant = await insertPlant(t.db, 'Done tomato');
    const planting = await insertPlanting(t.db, {
      gardenId: garden.id,
      plantId: plant.id,
      bedId: bed.id,
    });
    const care = new CareEventRepository(t.db);
    await care.upsertEvent({
      plantingId: planting.id,
      kind: 'water',
      occurrenceOn: '2026-05-01',
      action: 'completed',
      doneBy: owner.id,
    });
    await care.upsertEvent({
      plantingId: planting.id,
      kind: 'fertilize',
      occurrenceOn: '2026-05-01',
      action: 'dismissed',
      doneBy: owner.id,
    });
    await care.upsertScout(bed.id, '2026-05-01', 'completed', owner.id);
    await care.upsertEvent({
      plantingId: planting.id,
      kind: 'harvest',
      occurrenceOn: '2026-05-01',
      action: 'completed',
    });
    // Fixed times, so the order and the days do not depend on the clock.
    const at = (kind: 'water' | 'harvest', iso: string) =>
      t.db
        .update(gardenCareEvents)
        .set({ updatedAt: new Date(iso) })
        .where(and(eq(gardenCareEvents.plantingId, planting.id), eq(gardenCareEvents.kind, kind)));
    await at('water', '2026-05-03T09:00:00Z');
    await at('harvest', '2026-05-01T09:00:00Z');
    await t.db
      .update(gardenScoutEvents)
      .set({ updatedAt: new Date('2026-05-02T09:00:00Z') })
      .where(eq(gardenScoutEvents.bedId, bed.id));
    const name = owner.email.split('@')[0];
    const done = await care.listDone(garden.id, '2026-05-02', 10);
    expect(done.map((d) => [d.kind, d.commonName, d.bedName, d.doneBy, d.doneOn])).toEqual([
      ['water', plant.commonName, 'Done bed', name, '2026-05-03'],
      ['scout', null, 'Done bed', name, '2026-05-02'],
    ]);
    // Done before #306, nobody is recorded.
    expect((await care.listDone(garden.id, '2026-05-01', 10)).at(-1)).toMatchObject({
      kind: 'harvest',
      doneBy: null,
    });
    // A limit keeps the newest of both kinds together, not of each.
    const newest = await care.listDone(garden.id, '2026-05-01', 2);
    expect(newest.map((d) => d.kind)).toEqual(['water', 'scout']);
  });

  it('keeps a property’s not-a-problem pests, each once (ADR 0047)', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const other = await insertProperty(t.db, owner.id);
    const care = new CareEventRepository(t.db);
    await care.ignorePest(garden.id, 'aphids');
    await care.ignorePest(garden.id, 'aphids');
    await care.ignorePest(other.id, 'colorado-potato-beetle');
    expect(await care.listIgnoredPests(garden.id)).toEqual(['aphids']);
    await care.restorePest(garden.id, 'aphids');
    expect(await care.listIgnoredPests(garden.id)).toEqual([]);
    expect(await care.listIgnoredPests(other.id)).toEqual(['colorado-potato-beetle']);
  });
});

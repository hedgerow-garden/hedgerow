// Repository integration tests against a real PostgreSQL (PGlite): care
// done or dismissed per planting, scouting per bed, and pests a property
// marks as not a problem.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
    await care.upsertEvent(planting.id, 'water', '2026-05-01', 'completed');
    await care.upsertEvent(planting.id, 'water', '2026-05-01', 'dismissed');
    await care.upsertEvent(planting.id, 'fertilize', '2026-05-01', 'completed');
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

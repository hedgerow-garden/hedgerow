// Repository integration tests against a real PostgreSQL (PGlite): the
// planting calendar's planned crops for this season and the next.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CalendarEntryRepository } from './calendar-entry-repository';
import { PlantingRepository } from './planting-repository';
import {
  createTestDb,
  insertPlant,
  insertProperty,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

describe('CalendarEntryRepository', () => {
  it('plans a crop once as a planting, lists it, and removes only what is unplaced (ADR 0040)', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const plant = await insertPlant(t.db, 'Calendar Plant');
    const calendar = new CalendarEntryRepository(t.db);
    expect(await calendar.addPlanned(garden.id, plant.id, 'annual')).toEqual({ created: true });
    expect(await calendar.addPlanned(garden.id, plant.id, 'annual')).toEqual({ created: false });
    const [planned] = await new PlantingRepository(t.db).listAllForLayout(garden.id);
    expect(planned).toMatchObject({ plantId: plant.id, bedId: null, plantedOn: null });
    expect((await calendar.listByGarden(garden.id, 1, 20)).totalCount).toBe(1);
    await calendar.removePlanned(garden.id, plant.id);
    expect((await calendar.listByGarden(garden.id, 1, 20)).totalCount).toBe(0);
  });

  it('flags planned and planted crops, and keeps one in the ground when removed', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const planned = await insertPlant(t.db, 'Planned Plant');
    const both = await insertPlant(t.db, 'Both Plant');
    const calendar = new CalendarEntryRepository(t.db);
    await calendar.addPlanned(garden.id, planned.id, 'annual');
    await new PlantingRepository(t.db).insert({
      gardenId: garden.id,
      plantId: both.id,
      bedId: null,
      plantedOn: '2026-04-01',
      harvestedOn: null,
    });
    await new PlantingRepository(t.db).insert({
      gardenId: garden.id,
      plantId: both.id,
      bedId: null,
      plantedOn: null,
      harvestedOn: null,
    });
    const flags = async () =>
      (await calendar.listByGarden(garden.id, 1, 20)).items.map((row) => [
        row.commonName,
        row.planned,
        row.planted,
      ]);
    expect(await flags()).toEqual([
      ['Both Plant', true, true],
      ['Planned Plant', true, false],
    ]);
    await calendar.removePlanned(garden.id, both.id);
    expect(await flags()).toEqual([
      ['Both Plant', false, true],
      ['Planned Plant', true, false],
    ]);
    expect((await calendar.listByGarden(garden.id, 1, 1)).totalCount).toBe(2);
  });

  it('plans the next season apart from this one', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const plant = await insertPlant(t.db, 'Next Plant');
    const calendar = new CalendarEntryRepository(t.db);
    const next = new Date().getUTCFullYear() + 1;
    expect(await calendar.addPlanned(garden.id, plant.id, 'annual', next)).toEqual({
      created: true,
    });
    expect((await calendar.listByGarden(garden.id, 1, 20)).totalCount).toBe(0);
    expect((await calendar.listByGarden(garden.id, 1, 20, next)).totalCount).toBe(1);
    // This season can still plan it too.
    expect(await calendar.addPlanned(garden.id, plant.id, 'annual')).toEqual({ created: true });
  });
});

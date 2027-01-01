// A property's own varieties against a real PostgreSQL (PGlite): one name per
// plant, kept while a planting or packet uses it, and shown in place of the
// catalog cultivar wherever a planting is named (#308).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { gardens, plants } from '@hedgerow/database';
import {
  createTestDb,
  insertPlant,
  insertProperty,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';
import { PlantingRepository } from './planting-repository';
import { SeedPacketRepository } from './seed-packet-repository';
import { VarietyRepository } from './variety-repository';

let t: TestDb;
let varieties: VarietyRepository;
let plantings: PlantingRepository;
let packets: SeedPacketRepository;

beforeAll(async () => {
  t = await createTestDb();
  varieties = new VarietyRepository(t.db);
  plantings = new PlantingRepository(t.db);
  packets = new SeedPacketRepository(t.db);
});
afterAll(() => t.close());

async function property() {
  return insertProperty(t.db, (await insertUser(t.db)).id);
}

/** A variety of the plant at the property; its name is stored as given. */
async function addVariety(
  gardenId: string,
  plantId: string,
  name: string,
  more: { daysToMaturity?: number } = {},
) {
  const id = await varieties.insert({
    gardenId,
    plantId,
    name,
    nameNormalized: name.toLowerCase(),
    note: null,
    daysToMaturity: more.daysToMaturity ?? null,
  });
  return id!;
}

describe('VarietyRepository', () => {
  it('lists a property’s varieties by plant then name, and reads one only through it', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    const bean = await insertPlant(t.db, 'Bean');
    const kerry = await addVariety(garden.id, tomato.id, 'Kerry');
    await addVariety(garden.id, tomato.id, 'Cork');
    await addVariety(garden.id, bean.id, 'Blue Lake');
    await addVariety((await property()).id, tomato.id, 'Elsewhere');
    expect((await varieties.list(garden.id)).map((v) => [v.commonName, v.name])).toEqual([
      ['Bean', 'Blue Lake'],
      ['Tomato', 'Cork'],
      ['Tomato', 'Kerry'],
    ]);
    expect(await varieties.get(garden.id, kerry)).toMatchObject({ name: 'Kerry' });
    expect(await varieties.get((await property()).id, kerry)).toBeNull();
  });

  it('refuses a second name for the same plant, on adding and on renaming', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    await addVariety(garden.id, tomato.id, 'Cork');
    const kerry = await addVariety(garden.id, tomato.id, 'Kerry');
    expect(
      await varieties.insert({
        gardenId: garden.id,
        plantId: tomato.id,
        name: 'CORK',
        nameNormalized: 'cork',
        note: null,
        daysToMaturity: null,
      }),
    ).toBeNull();
    expect(await varieties.update(garden.id, kerry, { name: 'Cork', nameNormalized: 'cork' })).toBe(
      false,
    );
    expect(await varieties.update(garden.id, kerry, { daysToMaturity: 65 })).toBe(true);
    expect(await varieties.get(garden.id, kerry)).toMatchObject({ daysToMaturity: 65 });
  });

  it('keeps a variety a planting or packet uses, and deletes it once none does', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    const cork = await addVariety(garden.id, tomato.id, 'Cork');
    const planting = await plantings.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      varietyId: cork,
      bedId: null,
      plantedOn: null,
      harvestedOn: null,
    });
    const packet = await packets.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      varietyId: cork,
      packedForYear: null,
      grams: null,
      seeds: null,
      note: null,
    });
    expect(await varieties.delete(garden.id, cork)).toBe(false);
    await plantings.delete(garden.id, planting.id);
    expect(await varieties.delete(garden.id, cork)).toBe(false);
    await packets.delete(garden.id, packet);
    expect(await varieties.delete(garden.id, cork)).toBe(true);
    expect(await varieties.get(garden.id, cork)).toBeNull();
  });

  it('goes with its property, plantings and all', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    const cork = await addVariety(garden.id, tomato.id, 'Cork');
    await plantings.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      varietyId: cork,
      bedId: null,
      plantedOn: null,
      harvestedOn: null,
    });
    await t.db.delete(gardens).where(eq(gardens.id, garden.id));
    expect(await varieties.get(garden.id, cork)).toBeNull();
  });

  it('passes on a failure that is not a name in use or a variety in use', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    const cork = await addVariety(garden.id, tomato.id, 'Cork');
    const long = 'x'.repeat(81);
    await expect(
      varieties.update(garden.id, cork, { name: long, nameNormalized: long }),
    ).rejects.toThrow();
    await expect(varieties.delete(garden.id, 'not-a-uuid')).rejects.toThrow();
  });

  it('knows whether the catalog has a plant', async () => {
    const tomato = await insertPlant(t.db, 'Tomato');
    expect(await varieties.plantExists(tomato.id)).toBe(true);
    expect(await varieties.plantExists(crypto.randomUUID())).toBe(false);
  });
});

describe('A planting of a property’s own variety', () => {
  it('is named by the variety, and its days to maturity time its harvest', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    await t.db.update(plants).set({ daysToMaturity: 80 }).where(eq(plants.id, tomato.id));
    const cork = await addVariety(garden.id, tomato.id, 'Cork', { daysToMaturity: 60 });
    const planting = await plantings.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      varietyId: cork,
      bedId: null,
      plantedOn: '2026-05-01',
      harvestedOn: null,
    });
    await plantings.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      bedId: null,
      plantedOn: '2026-05-01',
      harvestedOn: null,
    });

    expect(await plantings.getInGarden(garden.id, planting.id)).toMatchObject({
      varietyId: cork,
      cultivar: 'Cork',
    });
    const listed = await plantings.listByGarden(garden.id, 1, 50);
    expect(listed.items.map((p) => p.cultivar).sort()).toEqual(['Cork', null]);
    const reminders = await plantings.listAllForReminders(garden.id);
    const byDays = reminders.sort((a, b) => (a.daysToMaturity ?? 0) - (b.daysToMaturity ?? 0));
    expect(byDays.map((p) => [p.cultivar, p.daysToMaturity])).toEqual([
      ['Cork', 60],
      [null, 80],
    ]);
    expect((await plantings.listForExport(garden.id)).map((p) => p.cultivar).sort()).toEqual([
      'Cork',
      null,
    ]);
    expect(await plantings.listVarieties(garden.id)).toEqual([
      { id: cork, plantId: tomato.id, name: 'Cork' },
    ]);
    expect(await plantings.findVariety(garden.id, cork)).toEqual({ id: cork, plantId: tomato.id });
    expect(await plantings.findVariety((await property()).id, cork)).toBeNull();
  });

  it('goes back to the catalog plant’s name when its variety is taken off', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    const cork = await addVariety(garden.id, tomato.id, 'Cork');
    const planting = await plantings.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      varietyId: cork,
      bedId: null,
      plantedOn: null,
      harvestedOn: null,
    });
    await plantings.update(garden.id, planting.id, { varietyId: null });
    expect(await plantings.getInGarden(garden.id, planting.id)).toMatchObject({
      varietyId: null,
      cultivar: null,
    });
  });

  it('names a seed packet by its variety too', async () => {
    const garden = await property();
    const tomato = await insertPlant(t.db, 'Tomato');
    const cork = await addVariety(garden.id, tomato.id, 'Cork');
    await packets.insert({
      gardenId: garden.id,
      plantId: tomato.id,
      varietyId: cork,
      packedForYear: null,
      grams: null,
      seeds: 30,
      note: null,
    });
    expect(await packets.list(garden.id)).toEqual([
      expect.objectContaining({ varietyId: cork, cultivar: 'Cork', seeds: 30 }),
    ]);
  });
});

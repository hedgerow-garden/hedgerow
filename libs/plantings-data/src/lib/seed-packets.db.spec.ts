// Seed packets against a real PostgreSQL (PGlite): scoped to one property,
// named and ordered by their plant, and bounded by the table's checks.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { plants } from '@hedgerow/database';
import {
  createTestDb,
  insertPlant,
  insertProperty,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';
import { SeedPacketRepository } from './seed-packet-repository';

let t: TestDb;
let packets: SeedPacketRepository;

beforeAll(async () => {
  t = await createTestDb();
  packets = new SeedPacketRepository(t.db);
});
afterAll(() => t.close());

const empty = { packedForYear: null, grams: null, seeds: null, note: null };

async function property() {
  return insertProperty(t.db, (await insertUser(t.db)).id);
}

describe('SeedPacketRepository', () => {
  it('lists a property’s packets A to Z with how long each plant’s seed keeps', async () => {
    const garden = await property();
    const zinnia = await insertPlant(t.db, 'Zinnia');
    const aster = await insertPlant(t.db, 'Aster');
    await t.db.update(plants).set({ seedViabilityYears: 2 }).where(eq(plants.id, aster.id));
    await packets.insert({ ...empty, gardenId: garden.id, plantId: zinnia.id, seeds: 40 });
    await packets.insert({
      gardenId: garden.id,
      plantId: aster.id,
      packedForYear: 2026,
      grams: 1.5,
      seeds: null,
      note: 'Swap',
    });
    await packets.insert({ ...empty, gardenId: (await property()).id, plantId: aster.id });

    expect(await packets.list(garden.id)).toEqual([
      expect.objectContaining({
        commonName: 'Aster',
        packedForYear: 2026,
        grams: 1.5,
        note: 'Swap',
        viabilityYears: 2,
      }),
      expect.objectContaining({ commonName: 'Zinnia', seeds: 40, viabilityYears: null }),
    ]);
  });

  it('reads, changes, and deletes a packet only through its own property', async () => {
    const garden = await property();
    const other = await property();
    const plant = await insertPlant(t.db);
    const id = await packets.insert({ ...empty, gardenId: garden.id, plantId: plant.id, grams: 3 });

    expect(await packets.get(other.id, id)).toBeNull();
    await packets.update(other.id, id, { grams: 0 });
    await packets.delete(other.id, id);
    expect(await packets.get(garden.id, id)).toMatchObject({ grams: 3 });

    await packets.update(garden.id, id, { grams: null, seeds: 500 });
    expect(await packets.get(garden.id, id)).toMatchObject({ grams: null, seeds: 500 });
    await packets.delete(garden.id, id);
    expect(await packets.get(garden.id, id)).toBeNull();
  });

  it('refuses a negative amount or an impossible year', async () => {
    const garden = await property();
    const plant = await insertPlant(t.db);
    const base = { ...empty, gardenId: garden.id, plantId: plant.id };
    await expect(packets.insert({ ...base, grams: -1 })).rejects.toThrow();
    await expect(packets.insert({ ...base, packedForYear: 1800 })).rejects.toThrow();
  });

  it('knows which plants the catalog has', async () => {
    const plant = await insertPlant(t.db);
    expect(await packets.plantExists(plant.id)).toBe(true);
    expect(await packets.plantExists(crypto.randomUUID())).toBe(false);
  });
});

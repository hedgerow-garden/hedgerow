// Repository tests against a real PostgreSQL (PGlite) for pest sightings and a
// property's own pests (ADR 0051). Every test makes its own property and rows.
import { eq, getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BedRepository } from './bed-repository';
import { CatalogPestRepository } from './catalog-pest-repository';
import { isUniqueViolation } from '@hedgerow/database';
import { GardenRepository } from './garden-repository';
import { PestSightingRepository } from './pest-sighting-repository';
import { PlantingRepository } from './planting-repository';
import { YearRecordRepository } from './year-record-repository';
import * as schema from '@hedgerow/database';
import {
  createTestDb,
  gardenInput,
  insertUser,
  type TestDb,
  vegetableAreaId,
} from '@hedgerow/database/testing';

let t: TestDb;
let repo: PestSightingRepository;

beforeAll(async () => {
  t = await createTestDb();
  repo = new PestSightingRepository(t.db);
  await new CatalogPestRepository(t.db).replaceAll([
    pest('flea-beetles', 'Flea beetles', ['kale'], ['flea beetle']),
    pest('aphids', 'Aphids', ['kale', 'tomato'], []),
  ]);
  for (const crop of ['kale', 'tomato']) {
    await t.db
      .insert(schema.plants)
      .values({
        varietyKey: `dataset:${crop}`,
        commonName: crop,
        species: 'Testus plantus',
        plantType: 'vegetable',
        zoneMin: 3,
        zoneMax: 9,
        spacingInches: 12,
        daysToMaturity: 60,
        cropId: crop,
      })
      .onConflictDoNothing();
  }
});
afterAll(() => t.close());

function pest(id: string, name: string, crops: string[], aliases: string[]) {
  return {
    id,
    name,
    aliases,
    scientificName: null,
    kind: 'insect' as const,
    crops,
    signs: 'Small holes.',
    scoutStages: ['seedling' as const],
    controls: { cultural: [], physical: [], biological: [], organic: [], conventional: [] },
    occursIn: null,
    regions: [],
  };
}

/** A member's property with one bed, a kale planting in it, and a harvested tomato. */
async function property() {
  const owner = await insertUser(t.db);
  const garden = await new GardenRepository(t.db).createOwned(gardenInput(owner.id));
  const bed = await new BedRepository(t.db).insert({
    gardenId: garden.id,
    name: 'North',
    nameNormalized: 'north',
    originXInches: 0,
    originYInches: 0,
    lengthInches: 96,
    widthInches: 48,
    areaId: await vegetableAreaId(t.db, garden.id),
  });
  const plantId = async (crop: string) =>
    (await t.db.query.plants.findFirst({ where: eq(schema.plants.varietyKey, `dataset:${crop}`) }))!
      .id;
  const plantings = new PlantingRepository(t.db);
  const kale = await plantings.insert({
    gardenId: garden.id,
    plantId: await plantId('kale'),
    bedId: bed.id,
    plantedOn: '2026-04-01',
    harvestedOn: null,
  });
  await plantings.insert({
    gardenId: garden.id,
    plantId: await plantId('tomato'),
    bedId: bed.id,
    plantedOn: '2026-04-01',
    harvestedOn: '2026-08-01',
  });
  return { owner, gardenId: garden.id, bedId: bed.id, kaleId: kale.id };
}

const sighting = (
  p: Awaited<ReturnType<typeof property>>,
  pestIds: { catalogPestId?: string; gardenPestId?: string },
  seenOn = '2026-06-01',
) =>
  repo.insertSighting({
    gardenId: p.gardenId,
    bedId: p.bedId,
    plantingId: null,
    catalogPestId: pestIds.catalogPestId ?? null,
    gardenPestId: pestIds.gardenPestId ?? null,
    seenOn,
    severity: 'few',
    note: null,
    recordedBy: p.owner.id,
  });

describe('pest sighting lookup sources', () => {
  it('lists every catalog pest A to Z, with aliases and crops', async () => {
    expect(await repo.catalogPests()).toEqual([
      { id: 'aphids', name: 'Aphids', aliases: [], crops: ['kale', 'tomato'] },
      { id: 'flea-beetles', name: 'Flea beetles', aliases: ['flea beetle'], crops: ['kale'] },
    ]);
  });

  it('knows which crop ids the catalog holds', async () => {
    expect((await repo.knownCrops(['kale', 'okra', 'tomato'])).sort()).toEqual(['kale', 'tomato']);
    expect(await repo.knownCrops([])).toEqual([]);
  });

  it('reads one catalog pest whole, or null for one it lacks', async () => {
    const catalog = new CatalogPestRepository(t.db);
    expect(await catalog.get('flea-beetles')).toMatchObject({
      name: 'Flea beetles',
      signs: 'Small holes.',
      regions: [],
    });
    expect(await catalog.get('earwigs')).toBeNull();
  });

  it("names a bed's growing crops, leaving out what was harvested", async () => {
    const p = await property();
    expect(await repo.bedCrops(p.gardenId, p.bedId)).toEqual(['kale']);
  });
});

describe("a property's own pests", () => {
  it('adds, lists with sighting counts, renames, and deletes them', async () => {
    const p = await property();
    const id = await repo.insertGardenPest({
      gardenId: p.gardenId,
      name: 'Earwigs',
      crops: ['kale'],
      createdBy: p.owner.id,
    });
    await sighting(p, { gardenPestId: id });
    expect(await repo.listGardenPests(p.gardenId)).toEqual([
      { id, name: 'Earwigs', crops: ['kale'], sightings: 1 },
    ]);

    await repo.updateGardenPest(p.gardenId, id, { name: 'European earwig', crops: ['tomato'] });
    expect(await repo.getGardenPest(p.gardenId, id)).toMatchObject({
      name: 'European earwig',
      crops: ['tomato'],
    });

    const unused = await repo.insertGardenPest({
      gardenId: p.gardenId,
      name: 'Pill bugs',
      crops: ['kale'],
      createdBy: p.owner.id,
    });
    await repo.deleteGardenPest(p.gardenId, unused);
    expect(await repo.getGardenPest(p.gardenId, unused)).toBeNull();
  });

  it('refuses a second pest with the same name in a property, whatever its case', async () => {
    const p = await property();
    const add = (name: string) =>
      repo.insertGardenPest({ gardenId: p.gardenId, name, crops: ['kale'], createdBy: p.owner.id });
    await add('Earwigs');
    const err = await add('EARWIGS').catch((e: unknown) => e);
    expect(isUniqueViolation(err)).toBe(true);
    // Another property may use the same name.
    const other = await property();
    await expect(
      repo.insertGardenPest({
        gardenId: other.gardenId,
        name: 'Earwigs',
        crops: ['kale'],
        createdBy: other.owner.id,
      }),
    ).resolves.toEqual(expect.any(String));
  });

  it('cannot delete a pest that sightings name, but deleting the property removes both', async () => {
    const p = await property();
    const id = await repo.insertGardenPest({
      gardenId: p.gardenId,
      name: 'Earwigs',
      crops: ['kale'],
      createdBy: p.owner.id,
    });
    await sighting(p, { gardenPestId: id });
    await expect(repo.deleteGardenPest(p.gardenId, id)).rejects.toThrow();

    await t.db.delete(schema.gardens).where(eq(schema.gardens.id, p.gardenId));
    expect(
      await t.db.select().from(schema.gardenPests).where(eq(schema.gardenPests.id, id)),
    ).toEqual([]);
  });
});

describe('pest sightings', () => {
  it('lists a property’s sightings newest first, naming each pest and who recorded it', async () => {
    const p = await property();
    const earwigs = await repo.insertGardenPest({
      gardenId: p.gardenId,
      name: 'Earwigs',
      crops: ['kale'],
      createdBy: p.owner.id,
    });
    await sighting(p, { catalogPestId: 'flea-beetles' }, '2026-05-01');
    await sighting(p, { gardenPestId: earwigs }, '2026-06-01');

    const list = await repo.listSightings(p.gardenId);
    expect(list.map((s) => [s.seenOn, s.pest])).toEqual([
      ['2026-06-01', { source: 'property', id: earwigs, name: 'Earwigs' }],
      ['2026-05-01', { source: 'catalog', id: 'flea-beetles', name: 'Flea beetles' }],
    ]);
    expect(list[0]).toMatchObject({ bedName: 'North', recordedBy: p.owner.displayName });
  });

  it('keeps a sighting whose catalog pest a later release dropped, named by its id', async () => {
    const p = await property();
    await sighting(p, { catalogPestId: 'cabbage-root-maggot' });
    expect((await repo.listSightings(p.gardenId))[0]?.pest).toEqual({
      source: 'catalog',
      id: 'cabbage-root-maggot',
      name: 'cabbage-root-maggot',
    });
  });

  it('lists one bed’s sightings, and changes and deletes a sighting', async () => {
    const p = await property();
    const id = await sighting(p, { catalogPestId: 'aphids' });
    expect(await repo.listSightings(p.gardenId, crypto.randomUUID())).toEqual([]);
    expect((await repo.listSightings(p.gardenId, p.bedId)).map((s) => s.id)).toEqual([id]);

    await repo.updateSighting(p.gardenId, id, { severity: 'damaging', note: 'Under the leaves' });
    expect(await repo.getSighting(p.gardenId, id)).toMatchObject({
      severity: 'damaging',
      note: 'Under the leaves',
    });
    // Another property cannot see it.
    const other = await property();
    expect(await repo.getSighting(other.gardenId, id)).toBeNull();

    await repo.deleteSighting(p.gardenId, id);
    expect(await repo.getSighting(p.gardenId, id)).toBeNull();
  });

  it('stores exactly one pest per sighting', async () => {
    const p = await property();
    const earwigs = await repo.insertGardenPest({
      gardenId: p.gardenId,
      name: 'Earwigs',
      crops: ['kale'],
      createdBy: p.owner.id,
    });
    await expect(sighting(p, {})).rejects.toThrow();
    await expect(sighting(p, { catalogPestId: 'aphids', gardenPestId: earwigs })).rejects.toThrow();
  });

  it('keeps a sighting when its planting is deleted, and clears the planting', async () => {
    const p = await property();
    const id = await repo.insertSighting({
      gardenId: p.gardenId,
      bedId: p.bedId,
      plantingId: p.kaleId,
      catalogPestId: 'aphids',
      gardenPestId: null,
      seenOn: '2026-06-01',
      severity: 'spreading',
      note: null,
      recordedBy: p.owner.id,
    });
    await t.db.delete(schema.gardenPlantings).where(eq(schema.gardenPlantings.id, p.kaleId));
    expect((await repo.getSighting(p.gardenId, id))?.plantingId).toBeNull();
  });
});

describe("next season's advice", () => {
  it('gives each pest seen on a bed the season before, on its latest day, with the crops it attacks', async () => {
    const p = await property();
    const earwigs = await repo.insertGardenPest({
      gardenId: p.gardenId,
      name: 'Earwigs',
      crops: ['kale'],
      createdBy: p.owner.id,
    });
    await sighting(p, { catalogPestId: 'flea-beetles' }, '2025-05-10');
    await sighting(p, { catalogPestId: 'flea-beetles' }, '2025-06-20');
    await sighting(p, { gardenPestId: earwigs }, '2025-08-01');
    // This season's, the one before last, and one the catalog dropped give no advice.
    await sighting(p, { catalogPestId: 'aphids' }, '2026-06-01');
    await sighting(p, { catalogPestId: 'aphids' }, '2024-06-01');
    await sighting(p, { catalogPestId: 'cutworms' }, '2025-06-01');
    const advice = await new YearRecordRepository(t.db).layoutAdvice(p.gardenId, 2026);
    expect(advice.pests).toEqual([
      { bedId: p.bedId, pestName: 'Earwigs', crops: ['kale'], seenOn: '2025-08-01' },
      { bedId: p.bedId, pestName: 'Flea beetles', crops: ['kale'], seenOn: '2025-06-20' },
    ]);
  });
});

describe('what deleting a row does to sightings and pests', () => {
  /** Each foreign key's referenced table and delete action. */
  const deletes = (table: Parameters<typeof getTableConfig>[0]) =>
    Object.fromEntries(
      getTableConfig(table).foreignKeys.map((fk) => {
        const ref = fk.reference();
        return [
          ref.columns[0]!.name,
          `${getTableName(ref.foreignTable)} ${fk.onDelete ?? 'no action'}`,
        ];
      }),
    );

  it('removes them with their property or bed, keeps them past a planting or account, and holds a pest in use', () => {
    expect(deletes(schema.gardenPestSightings)).toEqual({
      garden_id: 'gardens cascade',
      bed_id: 'garden_beds cascade',
      planting_id: 'garden_plantings set null',
      garden_pest_id: 'garden_pests no action',
      recorded_by: 'users set null',
    });
    expect(deletes(schema.gardenPests)).toEqual({
      garden_id: 'gardens cascade',
      created_by: 'users set null',
    });
  });
});

// Repository integration tests against a real PostgreSQL (PGlite): closing a
// season, rotation and pest advice, and companion pairs.
import { eq } from 'drizzle-orm';
import * as schema from '@hedgerow/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BedRepository } from './bed-repository';
import { PlantingRepository } from './planting-repository';
import { YearRecordRepository } from './year-record-repository';
import {
  createTestDb,
  insertPlant,
  insertProperty,
  insertUser,
  vegetableAreaId,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

describe('YearRecordRepository', () => {
  it('closing a season opens the next and carries perennials forward', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const plant = await insertPlant(t.db, 'Season Plant');
    const bed = await new BedRepository(t.db).insert({
      gardenId: garden.id,
      areaId: await vegetableAreaId(t.db, garden.id),
      name: 'Rotation bed',
      nameNormalized: 'rotation bed',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 48,
      widthInches: 48,
    });
    const plantings = new PlantingRepository(t.db);
    const annual = await plantings.insert({
      gardenId: garden.id,
      plantId: plant.id,
      bedId: bed.id,
      plantedOn: null,
      harvestedOn: null,
      seasonYear: 2026,
    });
    const tree = await plantings.insert({
      gardenId: garden.id,
      plantId: plant.id,
      bedId: null,
      plantedOn: null,
      harvestedOn: null,
      seasonYear: 2026,
      life: 'tree',
    });
    const seasons = new YearRecordRepository(t.db);
    expect(await seasons.openYear(garden.id)).toBeNull();

    const closed = await seasons.close(garden.id, new Date('2026-11-01T00:00:00Z'));
    expect(closed).toEqual({ closedYear: 2026, openYear: 2027 });
    expect(await seasons.openYear(garden.id)).toBe(2027);
    expect((await plantings.getById(tree.id))?.seasonYear).toBe(2027);
    expect((await plantings.getById(annual.id))?.seasonYear).toBe(2026);

    // Last year's annual in this bed shows up as rotation advice and "plant again".
    await t.db
      .update(schema.plants)
      .set({ family: 'Cabbage family' })
      .where(eq(schema.plants.id, plant.id));
    const advice = await seasons.layoutAdvice(garden.id);
    expect(advice.prior).toEqual([
      { bedId: bed.id, plantId: plant.id, commonName: 'Season Plant', family: 'Cabbage family' },
    ]);
    const snapshot = await seasons.snapshot(garden.id);
    expect(JSON.stringify(snapshot)).toContain('Rotation bed');

    // A planting added after closing 2026 (still in 2026) belongs to 2027.
    const next = await plantings.insert({
      gardenId: garden.id,
      plantId: plant.id,
      bedId: bed.id,
      plantedOn: null,
      harvestedOn: null,
    });
    expect(next.seasonYear).toBe(2027);
  });

  it('plant again and rotation hints name each bed’s annual once, not one already back', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const bed = await new BedRepository(t.db).insert({
      gardenId: garden.id,
      areaId: await vegetableAreaId(t.db, garden.id),
      name: 'Hint bed',
      nameNormalized: 'hint bed',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 48,
      widthInches: 48,
    });
    const [peas, rhubarb, leeks, beans] = await Promise.all(
      ['Hint Peas', 'Hint Rhubarb', 'Hint Leeks', 'Hint Beans'].map((n) => insertPlant(t.db, n)),
    );
    const plantings = new PlantingRepository(t.db);
    const sow = (
      plantId: string,
      over: { bedId?: string | null; life?: string; seasonYear?: number },
    ) =>
      plantings.insert({
        gardenId: garden.id,
        plantId,
        bedId: bed.id,
        plantedOn: null,
        harvestedOn: null,
        seasonYear: 2026,
        ...over,
      });
    // Peas twice in the bed, rhubarb a perennial there, leeks never placed, beans in the bed.
    await sow(peas!.id, {});
    await sow(peas!.id, {});
    await sow(rhubarb!.id, { life: 'perennial' });
    await sow(leeks!.id, { bedId: null });
    await sow(beans!.id, {});
    const seasons = new YearRecordRepository(t.db);
    await seasons.close(garden.id, new Date('2026-11-01T00:00:00Z'));
    // Beans are already back in the bed for 2027.
    await sow(beans!.id, { seasonYear: 2027 });

    const names = (rows: { commonName: string }[]) => rows.map((r) => r.commonName).sort();
    expect(names((await seasons.snapshot(garden.id)).plantAgain)).toEqual(['Hint Peas']);
    expect(names((await seasons.layoutAdvice(garden.id, 2027)).prior)).toEqual([
      'Hint Beans',
      'Hint Peas',
    ]);
  });

  it('stores one companion pair per kind and updates its reason', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const tomato = await insertPlant(t.db, 'Pair Tomato');
    const basil = await insertPlant(t.db, 'Pair Basil');
    const seasons = new YearRecordRepository(t.db);
    const pair = { gardenId: garden.id, plantId: tomato.id, otherPlantId: basil.id, kind: 'helps' };
    await seasons.addPair({ ...pair, reason: 'first' });
    await seasons.addPair({ ...pair, reason: 'updated' });
    const pairs = await seasons.listPairs(garden.id);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      plantName: 'Pair Tomato',
      otherName: 'Pair Basil',
      reason: 'updated',
    });
  });
  it('the planner sees dataset pairs between planted plants, and a household pair wins', async () => {
    // Pairs are made between crops, so a variety carries its crop's pairs.
    const crop = async (commonName: string, cropId: string, cultivar: string | null = null) => {
      const plant = await insertPlant(t.db, commonName);
      await t.db
        .update(schema.plants)
        .set({ cropId, cultivar })
        .where(eq(schema.plants.id, plant.id));
      return plant;
    };
    const pair = (cropId: string, otherCropId: string, kind: string, reason: string) => ({
      cropId,
      otherCropId,
      kind,
      reason,
      benefits: [],
      evidence: 'extension',
      shownIn: [],
    });
    await t.db
      .insert(schema.catalogCompanions)
      .values([
        pair('yr-basil', 'yr-tomato', 'helps', 'Basil reduced thrips on tomatoes.'),
        pair('yr-tomato', 'yr-potato', 'hinders', 'Both get late blight.'),
      ]);
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const cherry = await crop('Tomato', 'yr-tomato', 'Cherry');
    const basil = await crop('Basil', 'yr-basil');
    const potato = await crop('Potato', 'yr-potato');
    const plantings = new PlantingRepository(t.db);
    for (const plant of [cherry, basil, potato]) {
      await plantings.insert({
        gardenId: garden.id,
        plantId: plant.id,
        bedId: null,
        plantedOn: null,
        harvestedOn: null,
      });
    }

    const seasons = new YearRecordRepository(t.db);
    let advice = await seasons.layoutAdvice(garden.id);
    expect(advice.pairs.map((p) => [p.plantName, p.otherName, p.kind]).sort()).toEqual([
      ['Basil', 'Tomato', 'helps'],
      ['Tomato', 'Potato', 'hinders'],
    ]);

    await seasons.addPair({
      gardenId: garden.id,
      plantId: potato.id,
      otherPlantId: cherry.id,
      kind: 'helps',
      reason: 'Our own experience',
    });
    advice = await seasons.layoutAdvice(garden.id);
    expect(advice.pairs.map((p) => [p.plantName, p.otherName, p.kind, p.reason]).sort()).toEqual([
      ['Basil', 'Tomato', 'helps', 'Basil reduced thrips on tomatoes.'],
      ['Potato', 'Tomato', 'helps', 'Our own experience'],
    ]);
  });

  it('gives each pest seen on a bed the season before, on its latest day, with the crops it attacks', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const bed = await new BedRepository(t.db).insert({
      gardenId: garden.id,
      areaId: await vegetableAreaId(t.db, garden.id),
      name: 'Pest bed',
      nameNormalized: 'pest bed',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 48,
      widthInches: 48,
    });
    const controls = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };
    const catalogPest = (id: string, name: string, crops: string[]) => ({
      id,
      name,
      aliases: [],
      kind: 'insect',
      crops,
      signs: 'Small holes.',
      scoutStages: ['seedling'],
      controls,
      regions: [],
    });
    await t.db
      .insert(schema.catalogPests)
      .values([
        catalogPest('yr-flea-beetles', 'Flea beetles', ['kale']),
        catalogPest('yr-aphids', 'Aphids', ['kale', 'tomato']),
      ]);
    const [earwigs] = await t.db
      .insert(schema.gardenPests)
      .values({ gardenId: garden.id, name: 'Earwigs', crops: ['kale'] })
      .returning();
    const seen = (pest: { catalogPestId?: string; gardenPestId?: string }, seenOn: string) =>
      t.db.insert(schema.gardenPestSightings).values({
        gardenId: garden.id,
        bedId: bed.id,
        ...pest,
        seenOn,
        severity: 'few',
      });
    await seen({ catalogPestId: 'yr-flea-beetles' }, '2025-05-10');
    await seen({ catalogPestId: 'yr-flea-beetles' }, '2025-06-20');
    await seen({ gardenPestId: earwigs!.id }, '2025-08-01');
    // This season's, the one before last, and one the catalog dropped give no advice.
    await seen({ catalogPestId: 'yr-aphids' }, '2026-06-01');
    await seen({ catalogPestId: 'yr-aphids' }, '2024-06-01');
    await seen({ catalogPestId: 'yr-cutworms' }, '2025-06-01');
    const advice = await new YearRecordRepository(t.db).layoutAdvice(garden.id, 2026);
    expect(advice.pests).toEqual([
      { bedId: bed.id, pestName: 'Earwigs', crops: ['kale'], seenOn: '2025-08-01' },
      { bedId: bed.id, pestName: 'Flea beetles', crops: ['kale'], seenOn: '2025-06-20' },
    ]);
  });
});

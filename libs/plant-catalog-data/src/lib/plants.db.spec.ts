// Repository integration tests against a real PostgreSQL (PGlite): the plant
// catalog and the catalog pipeline's source links.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlantRepository, type PlantUpsertInput } from './plant-repository';
import { PlantSourceRepository } from './plant-source-repository';
import { createTestDb, insertPlant, type TestDb } from '@hedgerow/database/testing';

let t: TestDb;
let plantsRepo: PlantRepository;

beforeAll(async () => {
  t = await createTestDb();
  plantsRepo = new PlantRepository(t.db);
});
afterAll(() => t.close());

const variety = (key: string, over: Partial<PlantUpsertInput> = {}): PlantUpsertInput => ({
  varietyKey: key,
  commonName: `Name ${key}`,
  species: 'Solanum lycopersicum',
  cultivar: null,
  plantType: 'vegetable',
  zoneMin: 4,
  zoneMax: 9,
  sunRequirements: 'Full sun',
  waterNeeds: 'Moderate',
  daysToMaturity: 60,
  spacingInches: 18,
  provider: 'fixture',
  providerExternalId: key,
  ...over,
});

describe('PlantRepository', () => {
  it('upserts by variety key: inserts once, then updates the same row', async () => {
    const first = await plantsRepo.upsertByVarietyKey(variety('cat-a'));
    const again = await plantsRepo.upsertByVarietyKey(variety('cat-a', { daysToMaturity: 70 }));
    expect(again?.id).toBe(first?.id);
    expect((await plantsRepo.getById(first!.id))?.daysToMaturity).toBe(70);
  });

  it('reads several plants by id in one call, leaving out unknown ids', async () => {
    const a = await plantsRepo.upsertByVarietyKey(variety('ids-a'));
    const b = await plantsRepo.upsertByVarietyKey(variety('ids-b'));
    const rows = await plantsRepo.getByIds([a!.id, b!.id, crypto.randomUUID()]);
    expect(rows.map((r) => r.id).sort()).toEqual([a!.id, b!.id].sort());
    expect(await plantsRepo.getByIds([])).toEqual([]);
  });

  it('stores valid growing windows and drops nonsensical ones', async () => {
    const ok = await plantsRepo.upsertByVarietyKey(
      variety('cat-guidance', {
        growingGuidance: {
          indoorStart: { frostAnchor: 'last', weeksEarliest: -8, weeksLatest: -6 },
          outdoorSow: { frostAnchor: 'last', weeksEarliest: 4, weeksLatest: 1 },
          transplant: { frostAnchor: 'last', weeksEarliest: 1, weeksLatest: 99 },
          fallSow: { frostAnchor: 'first', weeksEarliest: -8, weeksLatest: -4 },
        },
      }),
    );
    const row = await plantsRepo.getById(ok!.id);
    expect(row).toMatchObject({ indoorFrostAnchor: 'last', indoorWeeksEarliest: -8 });
    expect(row).toMatchObject({ fallSowWeeksEarliest: -8, fallSowWeeksLatest: -4 });
    // Earliest after latest, and more than a year out, are both rejected.
    expect(row).toMatchObject({ sowFrostAnchor: null, transplantFrostAnchor: null });

    // An unknown anchor, and weeks that are not whole, are rejected too.
    const odd = await plantsRepo.upsertByVarietyKey(
      variety('cat-guidance-odd', {
        growingGuidance: {
          indoorStart: { frostAnchor: 'solstice' as 'last', weeksEarliest: -8, weeksLatest: -6 },
          outdoorSow: { frostAnchor: 'last', weeksEarliest: 1.5, weeksLatest: 3 },
          transplant: null,
          fallSow: null,
        },
      }),
    );
    expect(await plantsRepo.getById(odd!.id)).toMatchObject({
      indoorFrostAnchor: null,
      sowFrostAnchor: null,
    });
  });

  it('stores the coldest zone for a fall sowing, and drops one outside 1 to 13', async () => {
    const fall = (minZone: number) => ({
      indoorStart: null,
      outdoorSow: null,
      transplant: null,
      fallSow: { frostAnchor: 'first' as const, weeksEarliest: -7, weeksLatest: -3, minZone },
    });
    const kept = await plantsRepo.upsertByVarietyKey(
      variety('cat-fall-zone', { growingGuidance: fall(8) }),
    );
    const dropped = await plantsRepo.upsertByVarietyKey(
      variety('cat-fall-zone-bad', { growingGuidance: fall(14) }),
    );
    expect(await plantsRepo.getById(kept!.id)).toMatchObject({ fallSowMinZone: 8 });
    expect(await plantsRepo.getById(dropped!.id)).toMatchObject({
      fallSowWeeksEarliest: -7,
      fallSowMinZone: null,
    });
  });

  it('stores a fall sowing only when it counts from the first frost', async () => {
    const spring = await plantsRepo.upsertByVarietyKey(
      variety('cat-fall-last', {
        growingGuidance: {
          indoorStart: null,
          outdoorSow: null,
          transplant: null,
          fallSow: { frostAnchor: 'last', weeksEarliest: -8, weeksLatest: -4 },
        },
      }),
    );
    expect(await plantsRepo.getById(spring!.id)).toMatchObject({ fallSowWeeksEarliest: null });
  });

  it('stores crop coefficients and stage lengths', async () => {
    const [row] = await plantsRepo.upsertManyByVarietyKey([
      variety('cat-kc', {
        cropCoefficients: {
          initial: 0.6,
          mid: 1.15,
          end: 0.8,
          stageDays: { initial: 35, development: 40, mid: 50, late: 30 },
        },
      }),
    ]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({
      kcInitial: 0.6,
      kcMid: 1.15,
      kcEnd: 0.8,
      stageDaysInitial: 35,
      stageDaysLate: 30,
    });
  });

  it('stores soil pH', async () => {
    const [row] = await plantsRepo.upsertManyByVarietyKey([
      variety('cat-ph', { soilPh: { min: 4.5, max: 5.5 } }),
    ]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({ soilPhMin: 4.5, soilPhMax: 5.5 });
  });

  it('stores seed facts, and clears them when the catalog drops them', async () => {
    const seeding = {
      seedsPerGram: { min: 0.97, max: 3.2 },
      minGerminationPercent: 70,
      viabilityYears: 3,
    };
    const [row] = await plantsRepo.upsertManyByVarietyKey([variety('cat-seed', { seeding })]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({
      seedsPerGramMin: 0.97,
      seedsPerGramMax: 3.2,
      minGerminationPercent: 70,
      seedViabilityYears: 3,
    });
    await plantsRepo.upsertManyByVarietyKey([variety('cat-seed', { seeding: null })]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({
      seedsPerGramMin: null,
      minGerminationPercent: null,
      seedViabilityYears: null,
    });
  });

  it('stores a retired plant as deprecated with its reason, and offers it again once restored', async () => {
    const retirement = { reason: 'Not sold.', replacedByKey: 'cat-napoli' };
    const [row] = await plantsRepo.upsertManyByVarietyKey([variety('cat-merida', { retirement })]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({
      status: 'deprecated',
      retiredReason: 'Not sold.',
      replacedByKey: 'cat-napoli',
    });
    await plantsRepo.upsertManyByVarietyKey([variety('cat-merida')]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({
      status: 'active',
      retiredReason: null,
      replacedByKey: null,
    });
  });

  it('finds a replacement only while it is still offered', async () => {
    const [napoli] = await plantsRepo.upsertManyByVarietyKey([variety('cat-repl')]);
    expect(await plantsRepo.getReplacement('cat-repl')).toEqual({
      id: napoli!.id,
      commonName: 'Name cat-repl',
      cultivar: null,
    });
    const retirement = { reason: 'Gone too.', replacedByKey: null };
    await plantsRepo.upsertManyByVarietyKey([variety('cat-repl', { retirement })]);
    expect(await plantsRepo.getReplacement('cat-repl')).toBeNull();
    expect(await plantsRepo.getReplacement(null)).toBeNull();
  });

  it('stores frost tolerance', async () => {
    const [row] = await plantsRepo.upsertManyByVarietyKey([
      variety('cat-frost', { frostTolerance: 'half-hardy' }),
    ]);
    expect(await plantsRepo.getById(row!.id)).toMatchObject({ frostTolerance: 'half-hardy' });
  });

  it('lists with search, zone, type, and paging; hides deprecated and spacing-less plants', async () => {
    await plantsRepo.upsertManyByVarietyKey([
      variety('list-tomato', { commonName: 'Listing Tomato' }),
      variety('list-palm', {
        commonName: 'Listing Palm',
        zoneMin: 10,
        zoneMax: 11,
        family: 'Listingfamily',
      }),
      variety('list-basil', { commonName: 'Listing Basil', plantType: 'herb' }),
      variety('list-nospace', { commonName: 'Listing Nospace', spacingInches: null }),
      variety('list-old', { commonName: 'Listing Old' }),
    ]);
    await plantsRepo.deprecateByVarietyKeys(['list-old']);
    const names = async (f: Partial<Parameters<PlantRepository['list']>[0]>) =>
      (await plantsRepo.list({ page: 1, pageSize: 50, q: 'Listing', ...f })).items.map(
        (p) => p.commonName,
      );
    expect(await names({})).toEqual(['Listing Basil', 'Listing Palm', 'Listing Tomato']);
    expect(await names({ zone: 6 })).toEqual(['Listing Basil', 'Listing Tomato']);
    expect(await names({ plantType: 'herb' })).toEqual(['Listing Basil']);
    expect(await names({ plantTypes: ['herb', 'vegetable'] })).toEqual([
      'Listing Basil',
      'Listing Palm',
      'Listing Tomato',
    ]);
    expect(await names({ plantTypes: ['fruit'] })).toEqual([]);
    // An empty batch writes nothing.
    expect(await plantsRepo.upsertManyByVarietyKey([])).toEqual([]);
    expect(await names({ family: 'Listingfamily' })).toEqual(['Listing Palm']);
    const families = await plantsRepo.families();
    expect(families).toContain('Listingfamily');
    expect(families).toEqual([...families].sort());
    expect(await names({ includeDeprecated: true })).toContain('Listing Old');
    expect(await names({ q: 'lycopersicum' })).toContain('Listing Tomato');
    const paged = await plantsRepo.list({ page: 2, pageSize: 2, q: 'Listing' });
    expect(paged.items.map((p) => p.commonName)).toEqual(['Listing Tomato']);
    expect(paged.totalCount).toBe(3);
  });

  it('pages through plants that share a name, each once', async () => {
    const keys = ['tie-a', 'tie-b', 'tie-c', 'tie-d', 'tie-e'];
    await plantsRepo.upsertManyByVarietyKey(
      keys.map((key) => variety(key, { commonName: 'Tiebreak Bean', cultivar: key })),
    );
    const ids: string[] = [];
    for (let page = 1; page <= keys.length; page++) {
      const { items } = await plantsRepo.list({ page, pageSize: 1, q: 'Tiebreak' });
      ids.push(...items.map((p) => p.id));
    }
    expect(new Set(ids).size).toBe(keys.length);
  });

  it('searches list a crop before its varieties, and varieties by name (#436)', async () => {
    await plantsRepo.upsertManyByVarietyKey([
      variety('order-herb-zeta', { commonName: 'Order Herb', cultivar: 'Zeta' }),
      variety('order-herb-alpha', { commonName: 'Order Herb', cultivar: 'Alpha' }),
      variety('order-herb', { commonName: 'Order Herb', cultivar: null }),
      variety('order-herb-mid', { commonName: 'Order Herb', cultivar: 'Mid' }),
    ]);
    const { items } = await plantsRepo.list({ page: 1, pageSize: 10, q: 'Order Herb' });
    expect(items.map((p) => p.cultivar)).toEqual([null, 'Alpha', 'Mid', 'Zeta']);
  });

  it('lists one crop’s active entries, the crop itself first', async () => {
    await plantsRepo.upsertManyByVarietyKey([
      variety('crop-bean-roma', { commonName: 'Crop Bean', cultivar: 'Roma', cropId: 'crop-bean' }),
      variety('crop-bean', { commonName: 'Crop Bean', cultivar: null, cropId: 'crop-bean' }),
      variety('crop-bean-blue', {
        commonName: 'Crop Bean',
        cultivar: 'Blue Lake',
        cropId: 'crop-bean',
      }),
      variety('crop-bean-old', { commonName: 'Crop Bean', cultivar: 'Old', cropId: 'crop-bean' }),
      variety('crop-pea', { commonName: 'Crop Pea', cultivar: null, cropId: 'crop-pea' }),
    ]);
    await plantsRepo.deprecateByVarietyKeys(['crop-bean-old']);
    const rows = await plantsRepo.listByCrop('crop-bean');
    expect(rows.map((r) => r.cultivar)).toEqual([null, 'Blue Lake', 'Roma']);
    expect(rows[0]).toEqual(
      expect.objectContaining({ commonName: 'Crop Bean', daysToMaturity: expect.anything() }),
    );
  });

  it("stores a tree's spacing by rootstock, on insert and on update", async () => {
    const spacing = { dwarf: 94, semiDwarf: 165, standard: null };
    await plantsRepo.upsertByVarietyKey(variety('rs-apple', { rootstockSpacingInches: spacing }));
    const [inserted] = (await plantsRepo.list({ page: 1, pageSize: 5, q: 'rs-apple' })).items;
    expect(inserted).toMatchObject({ dwarfSpacingInches: 94, standardSpacingInches: null });
    await plantsRepo.upsertManyByVarietyKey([
      variety('rs-apple', { rootstockSpacingInches: { ...spacing, standard: 295 } }),
    ]);
    const updated = await plantsRepo.getById(inserted!.id);
    expect(updated).toMatchObject({ semiDwarfSpacingInches: 165, standardSpacingInches: 295 });
  });

  it('stores a tree’s named rootstocks, and none when the catalog lists none', async () => {
    const m9 = {
      id: 'm9',
      name: 'M.9',
      sizeClass: 'dwarf' as const,
      sizePercent: { min: 30, max: 50 },
      spacingInches: null,
      support: 'always' as const,
      notes: 'Brittle roots.',
    };
    const [row] = await plantsRepo.upsertManyByVarietyKey([
      variety('named-apple', { namedRootstocks: [m9] }),
    ]);
    expect((await plantsRepo.getById(row!.id))?.namedRootstocks).toEqual([m9]);
    await plantsRepo.upsertManyByVarietyKey([variety('named-apple', { namedRootstocks: [] })]);
    expect((await plantsRepo.getById(row!.id))?.namedRootstocks).toBeNull();
  });

  it('stores crop coefficients by rootstock class', async () => {
    const kc = { dwarf: { initial: 0.45, mid: 1.05, end: 0.7 } };
    const [row] = await plantsRepo.upsertManyByVarietyKey([
      variety('kc-peach', { rootstockCropCoefficients: kc }),
    ]);
    expect((await plantsRepo.getById(row!.id))?.rootstockCropCoefficients).toEqual(kc);
  });

  it('stores height and years to fruit by rootstock class (#397)', async () => {
    const growth = { dwarf: { heightM: { min: 2.4, max: 4.3 }, yearsToFruit: { min: 2, max: 3 } } };
    const [row] = await plantsRepo.upsertManyByVarietyKey([
      variety('growth-apple', { rootstockGrowth: growth }),
    ]);
    expect((await plantsRepo.getById(row!.id))?.rootstockGrowth).toEqual(growth);
  });

  it('treats % and _ in a search as literal characters', async () => {
    await plantsRepo.upsertByVarietyKey(variety('pct', { commonName: 'Odd 100% Plant' }));
    await plantsRepo.upsertByVarietyKey(variety('pct2', { commonName: 'Odd 1000 Plant' }));
    const hits = await plantsRepo.list({ page: 1, pageSize: 10, q: '100%' });
    expect(hits.items.map((p) => p.commonName)).toEqual(['Odd 100% Plant']);
  });

  it('deprecates by key and reports how many rows changed', async () => {
    await plantsRepo.upsertByVarietyKey(variety('dep-1'));
    expect(await plantsRepo.deprecateByVarietyKeys(['dep-1', 'missing'])).toBe(1);
    expect(await plantsRepo.deprecateByVarietyKeys([])).toBe(0);
    const snap = await plantsRepo.listSnapshots();
    expect(snap.find((s) => s.varietyKey === 'dep-1')?.status).toBe('deprecated');
  });
});

describe('PlantSourceRepository', () => {
  it('replaces a plant’s source links', async () => {
    const plant = await insertPlant(t.db);
    const sources = new PlantSourceRepository(t.db);
    await sources.replaceForPlant(plant.id, [
      { sourceId: 'fixture', externalId: 'a' },
      { sourceId: 'other', externalId: 'b' },
    ]);
    await sources.replaceForPlant(plant.id, [{ sourceId: 'fixture', externalId: 'c' }]);
    const mine = (await sources.listAll()).filter((l) => l.plantId === plant.id);
    expect(mine.map((l) => [l.sourceId, l.externalId])).toEqual([['fixture', 'c']]);
    await sources.replaceForPlant(plant.id, []);
    expect((await sources.listAll()).filter((l) => l.plantId === plant.id)).toEqual([]);
  });
});

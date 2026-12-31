import { describe, expect, it, vi } from 'vitest';
import { PlantDetailService } from './plant-detail-service';

/** A plant page with no companion pairs to show. */
const noCompanions = { pairs: { listForCrops: async () => [] }, zonesForUser: async () => [] };
/** No pests in the catalog. */
const noPests = { catalog: { listForCrops: async () => [] }, placesForUser: async () => [] };

const tomatoRow = {
  id: 'p1',
  commonName: 'Tomato',
  species: 'Solanum lycopersicum',
  cultivar: null,
  plantType: 'vegetable',
  family: 'Nightshade family',
  cropId: 'tomato',
  zoneMin: 5,
  zoneMax: 10,
  sunRequirements: 'full',
  waterNeeds: 'medium',
  daysToMaturity: 70,
  spacingInches: 24,
  status: 'active',
  indoorFrostAnchor: 'last',
  indoorWeeksEarliest: -8,
  indoorWeeksLatest: -6,
  sowFrostAnchor: null,
  sowWeeksEarliest: null,
  sowWeeksLatest: null,
  transplantFrostAnchor: 'last',
  transplantWeeksEarliest: 1,
  transplantWeeksLatest: 2,
  growMinC: 10,
  growMaxC: 35,
  sowSoilMinC: 16,
  kcInitial: 0.6,
  kcMid: 1.15,
  kcEnd: 0.8,
  stageDaysInitial: 35,
  stageDaysDevelopment: 40,
  stageDaysMid: 50,
  stageDaysLate: 30,
};

describe('PlantDetailService', () => {
  it('returns null when plant missing', async () => {
    const plants = { getById: vi.fn().mockResolvedValue(null) };
    const favorites = { isFavorite: vi.fn() };
    const svc = new PlantDetailService(plants as never, favorites, noCompanions, noPests);
    await expect(svc.getById('missing', 'user-1')).resolves.toBeNull();
    expect(favorites.isFavorite).not.toHaveBeenCalled();
  });

  it('maps row and favorite flag', async () => {
    const plants = {
      getById: vi.fn().mockResolvedValue(tomatoRow),
      listByCrop: vi.fn().mockResolvedValue([]),
    };
    const favorites = { isFavorite: vi.fn().mockResolvedValue(true) };
    const svc = new PlantDetailService(plants as never, favorites, noCompanions, noPests);
    const detail = await svc.getById('p1', 'user-1');
    expect(detail?.isFavorite).toBe(true);
    expect(detail?.commonName).toBe('Tomato');
    expect(detail?.family).toBe('Nightshade family');
    expect(detail?.cropId).toBe('tomato');
    expect(detail?.growingGuidance.indoorStart).toEqual({
      frostAnchor: 'last',
      weeksEarliest: -8,
      weeksLatest: -6,
    });
    expect(detail?.growingGuidance.outdoorSow).toBeNull();
    expect(detail?.sowingTemperature).toEqual({ minC: 10, maxC: 35, minSoilC: 16 });
    expect(detail?.cropCoefficients).toEqual({
      initial: 0.6,
      mid: 1.15,
      end: 0.8,
      stageDays: { initial: 35, development: 40, mid: 50, late: 30 },
    });
  });

  it('says why a retired plant is retired and what to grow instead', async () => {
    const napoli = { id: 'p2', commonName: 'Carrot', cultivar: 'Napoli' };
    const plants = {
      getById: vi.fn().mockResolvedValue({
        ...tomatoRow,
        status: 'deprecated',
        retiredReason: 'Not sold.',
        replacedByKey: 'dataset:carrot-napoli',
      }),
      listByCrop: vi.fn().mockResolvedValue([]),
      getReplacement: vi.fn().mockResolvedValue(napoli),
    };
    const favorites = { isFavorite: vi.fn().mockResolvedValue(false) };
    const svc = new PlantDetailService(plants as never, favorites, noCompanions, noPests);
    expect(await svc.getById('p1', 'user-1')).toMatchObject({
      status: 'deprecated',
      retiredReason: 'Not sold.',
      replacement: napoli,
    });
    expect(plants.getReplacement).toHaveBeenCalledWith('dataset:carrot-napoli');
  });

  it('gives the soil temperature to sow at without a growing range', async () => {
    const plants = {
      getById: vi.fn().mockResolvedValue({ ...tomatoRow, growMinC: null, growMaxC: null }),
      listByCrop: vi.fn().mockResolvedValue([]),
    };
    const favorites = { isFavorite: vi.fn().mockResolvedValue(false) };
    const svc = new PlantDetailService(plants as never, favorites, noCompanions, noPests);
    const detail = await svc.getById('p1', 'user-1');
    expect(detail?.sowingTemperature).toEqual({ minC: null, maxC: null, minSoilC: 16 });
  });

  it('gives seed facts, a part range as no seeds per gram, and none without any', async () => {
    const detail = (row: object) =>
      new PlantDetailService(
        {
          getById: vi.fn().mockResolvedValue({ ...tomatoRow, ...row }),
          listByCrop: vi.fn().mockResolvedValue([]),
        } as never,
        { isFavorite: vi.fn().mockResolvedValue(false) },
        noCompanions,
        noPests,
      ).getById('p1', 'user-1');
    expect(
      (await detail({ seedsPerGramMin: 350, seedsPerGramMax: 400, minGerminationPercent: 75 }))
        ?.seeding,
    ).toEqual({
      seedsPerGram: { min: 350, max: 400 },
      minGerminationPercent: 75,
      viabilityYears: null,
    });
    expect((await detail({ seedsPerGramMin: 350, seedViabilityYears: 3 }))?.seeding).toEqual({
      seedsPerGram: null,
      minGerminationPercent: null,
      viabilityYears: 3,
    });
    expect((await detail({}))?.seeding).toBeNull();
  });

  it('gives crop coefficients without stages, and none without coefficients', async () => {
    const row = {
      id: 'm',
      commonName: 'Mint',
      status: 'active',
      kcInitial: 0.6,
      kcMid: 1.15,
      kcEnd: 1.1,
    };
    const favorites = { isFavorite: vi.fn().mockResolvedValue(false) };
    const mint = await new PlantDetailService(
      { getById: vi.fn().mockResolvedValue(row) } as never,
      favorites,
      noCompanions,
      noPests,
    ).getById('m', 'u');
    expect(mint?.cropCoefficients).toEqual({ initial: 0.6, mid: 1.15, end: 1.1, stageDays: null });
    const basil = await new PlantDetailService(
      { getById: vi.fn().mockResolvedValue({ ...row, kcMid: null }) } as never,
      favorites,
      noCompanions,
      noPests,
    ).getById('m', 'u');
    expect(basil?.cropCoefficients).toBeNull();
  });

  it('lists the crop’s companion pairs, nearest the member’s property zones first', async () => {
    const pairAt = (name: string, zone: number) => ({
      cropId: name.toLowerCase(),
      name,
      kind: 'helps' as const,
      benefits: ['deters-pests' as const],
      evidence: 'research' as const,
      reason: 'x',
      reference: null,
      shownIn: [{ where: 'Somewhere', zones: { min: zone, max: zone } }],
      fromCropId: 'tomato',
    });
    const listForCrops = vi.fn().mockResolvedValue([pairAt('Basil', 9), pairAt('Marigold', 5)]);
    const svc = new PlantDetailService(
      {
        getById: vi.fn().mockResolvedValue({ id: 't', status: 'active', cropId: 'tomato' }),
        listByCrop: vi.fn().mockResolvedValue([]),
      } as never,
      { isFavorite: vi.fn().mockResolvedValue(false) },
      { pairs: { listForCrops }, zonesForUser: vi.fn().mockResolvedValue([6, 4]) },
      noPests,
    );
    const detail = await svc.getById('t', 'u');
    expect(listForCrops).toHaveBeenCalledWith(['tomato']);
    expect(detail?.companions.map((c) => c.name)).toEqual(['Marigold', 'Basil']);
    expect(detail?.companions[0]).not.toHaveProperty('fromCropId');
    expect(detail?.companionZones).toEqual([4, 6]);

    // A plant outside the dataset has no crop, so no pairs.
    const custom = await new PlantDetailService(
      { getById: vi.fn().mockResolvedValue({ id: 'c', status: 'active', cropId: null }) } as never,
      { isFavorite: vi.fn().mockResolvedValue(false) },
      { pairs: { listForCrops }, zonesForUser: vi.fn() },
      noPests,
    ).getById('c', 'u');
    expect(custom).toMatchObject({ companions: [], companionZones: [] });
  });

  it('lists the other entries of the same crop, and none for a plant outside the dataset', async () => {
    const entry = (id: string, cultivar: string | null) => ({
      id,
      commonName: 'Tomato',
      cultivar,
      daysToMaturity: 60,
      spacingInches: 24,
    });
    const listByCrop = vi
      .fn()
      .mockResolvedValue([entry('t', null), entry('c', 'Cherry'), entry('r', 'Roma')]);
    const plants = {
      getById: vi.fn(async (id: string) => ({
        id,
        status: 'active',
        cropId: id === 'x' ? null : 'tomato',
      })),
      listByCrop,
    };
    const svc = new PlantDetailService(
      plants as never,
      { isFavorite: vi.fn().mockResolvedValue(false) },
      noCompanions,
      noPests,
    );
    const cherry = await svc.getById('c', 'u');
    expect(listByCrop).toHaveBeenCalledWith('tomato');
    expect(cherry?.varieties.map((v) => v.id)).toEqual(['t', 'r']);
    listByCrop.mockClear();
    expect((await svc.getById('x', 'u'))?.varieties).toEqual([]);
    expect(listByCrop).not.toHaveBeenCalled();
  });

  it('returns leftover null spacing on getById', async () => {
    const plants = {
      getById: vi.fn().mockResolvedValue({
        id: 'old',
        commonName: 'Heirloom',
        species: 'Unknown',
        cultivar: null,
        plantType: 'vegetable',
        zoneMin: 5,
        zoneMax: 10,
        sunRequirements: null,
        waterNeeds: null,
        daysToMaturity: null,
        spacingInches: null,
        status: 'active',
        indoorFrostAnchor: null,
        indoorWeeksEarliest: null,
        indoorWeeksLatest: null,
        sowFrostAnchor: null,
        sowWeeksEarliest: null,
        sowWeeksLatest: null,
        transplantFrostAnchor: null,
        transplantWeeksEarliest: null,
        transplantWeeksLatest: null,
      }),
    };
    const favorites = { isFavorite: vi.fn().mockResolvedValue(false) };
    const svc = new PlantDetailService(plants as never, favorites, noCompanions, noPests);
    const detail = await svc.getById('old', 'user-1');
    expect(detail?.spacingInches).toBeNull();
    expect(detail?.commonName).toBe('Heirloom');
  });

  it('shows the crop’s pests with guidance for the member’s properties', async () => {
    const plants = {
      getById: vi.fn().mockResolvedValue({ id: 'p1', commonName: 'Potato', cropId: 'potato' }),
      listByCrop: vi.fn().mockResolvedValue([]),
    };
    const favorites = { isFavorite: vi.fn().mockResolvedValue(false) };
    const none = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };
    const listForCrops = vi.fn().mockResolvedValue([
      {
        id: 'colorado-potato-beetle',
        name: 'Colorado potato beetle',
        aliases: [],
        scientificName: null,
        kind: 'insect',
        crops: ['potato'],
        signs: 'Striped beetles',
        scoutStages: ['seedling'],
        controls: none,
        occursIn: ['US'],
        regions: [
          {
            where: 'Minnesota, USA',
            country: 'US',
            zones: { min: 3, max: 5 },
            when: 'Spring',
            threshold: null,
            controls: { ...none, organic: ['Spinosad'] },
            reference: 'UMN',
          },
        ],
      },
    ]);
    const svc = new PlantDetailService(plants as never, favorites, noCompanions, {
      catalog: { listForCrops },
      placesForUser: async () => [{ country: 'US', zone: 4 }],
    });
    const detail = await svc.getById('p1', 'user-1');
    expect(listForCrops).toHaveBeenCalledWith(['potato']);
    expect(detail?.pests).toEqual([
      expect.objectContaining({
        id: 'colorado-potato-beetle',
        regionMatch: 'country',
        region: expect.objectContaining({ where: 'Minnesota, USA' }),
      }),
    ]);
  });
});

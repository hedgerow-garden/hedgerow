import { describe, expect, it } from 'vitest';
import type { CatalogPestDto, GardenPestDto, PestSightingDto } from '@hedgerow/shared-types';
import { pestLookup, pestNameProblem, type CatalogPestEntry } from './lookup';
import {
  PestSightingService,
  type PestSightingInput,
  type PestSightingStore,
} from './pest-sighting-service';

const GARDEN = 'garden-1';
const BED = 'bed-1';
const TODAY = '2026-06-10';
const KALE_PLANTING = '00000000-0000-4000-8000-0000000000a1';

const catalog: CatalogPestEntry[] = [
  { id: 'flea-beetles', name: 'Flea beetles', aliases: ['Flea beetle'], crops: ['kale'] },
  { id: 'hornworm', name: 'Tomato hornworm', aliases: [], crops: ['tomato'] },
  { id: 'aphids', name: 'Aphids', aliases: [], crops: ['kale', 'tomato'] },
];

const NO_CONTROLS = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };

/** Flea beetles with guidance for one US region; the catalog says they live only in the US. */
const FLEA_BEETLES: CatalogPestDto = {
  ...catalog[0]!,
  scientificName: null,
  kind: 'insect',
  signs: 'Small round holes in leaves',
  scoutStages: ['seedling'],
  controls: { ...NO_CONTROLS, physical: ['Cover seedlings with row cover'] },
  occursIn: ['US'],
  regions: [
    {
      where: 'Minnesota',
      country: 'US',
      zones: { min: 3, max: 5 },
      when: 'May and June',
      threshold: null,
      controls: { ...NO_CONTROLS, organic: ['Spinosad'] },
      reference: 'University of Minnesota Extension',
    },
  ],
};

/** An in-memory store, beds, plantings, and members for one property. */
function setup(role: string | null = 'owner', country: string | null = 'US') {
  const own: Array<GardenPestDto & { gardenId: string }> = [];
  const sightings: Array<PestSightingDto & { gardenId: string }> = [];
  const restored: string[] = [];
  let next = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
  const withCounts = (gardenId: string) =>
    own
      .filter((p) => p.gardenId === gardenId)
      .map(({ gardenId: _g, ...p }) => ({
        ...p,
        sightings: sightings.filter((s) => s.pest.source === 'property' && s.pest.id === p.id)
          .length,
      }));
  const store: PestSightingStore = {
    catalogPests: async () => catalog,
    catalogPest: async (id) => (id === FLEA_BEETLES.id ? FLEA_BEETLES : null),
    gardenPlace: async () => ({ country, zone: 4 }),
    knownCrops: async (ids) => ids.filter((id) => ['kale', 'tomato'].includes(id)),
    bedCrops: async () => ['kale'],
    listGardenPests: async (gardenId) => withCounts(gardenId),
    getGardenPest: async (gardenId, id) => withCounts(gardenId).find((p) => p.id === id) ?? null,
    insertGardenPest: async (input) => {
      const id = uuid();
      own.push({
        id,
        gardenId: input.gardenId,
        name: input.name,
        crops: input.crops,
        sightings: 0,
      });
      return id;
    },
    updateGardenPest: async (_gardenId, id, patch) => {
      Object.assign(
        own.find((p) => p.id === id)!,
        patch,
      );
    },
    deleteGardenPest: async (_gardenId, id) => {
      own.splice(
        own.findIndex((p) => p.id === id),
        1,
      );
    },
    listSightings: async (gardenId, bedId) =>
      sightings.filter((s) => s.gardenId === gardenId && (!bedId || s.bedId === bedId)),
    getSighting: async (gardenId, id) =>
      sightings.find((s) => s.gardenId === gardenId && s.id === id) ?? null,
    insertSighting: async (input) => {
      const id = uuid();
      const pestId = input.gardenPestId ?? input.catalogPestId!;
      sightings.push({
        id,
        gardenId: input.gardenId,
        bedId: input.bedId,
        bedName: 'North',
        plantingId: input.plantingId,
        pest: {
          source: input.gardenPestId ? 'property' : 'catalog',
          id: pestId,
          name: pestId,
        },
        seenOn: input.seenOn,
        severity: input.severity,
        note: input.note,
        recordedBy: input.recordedBy,
      });
      return id;
    },
    updateSighting: async (_gardenId, id, patch) => {
      Object.assign(
        sightings.find((s) => s.id === id)!,
        patch,
      );
    },
    deleteSighting: async (_gardenId, id) => {
      sightings.splice(
        sightings.findIndex((s) => s.id === id),
        1,
      );
    },
  };
  const service = new PestSightingService(
    { get: async () => (role ? { role } : null) },
    store,
    {
      bedInGarden: async (_gardenId, bedId) => bedId === BED || bedId === 'bed-2',
      plantingBed: async (_gardenId, plantingId) =>
        plantingId === KALE_PLANTING ? BED : undefined,
    },
    { restore: async (_gardenId, pestId) => void restored.push(pestId) },
  );
  return { service, own, sightings, restored };
}

const seen = (overrides: Partial<PestSightingInput> = {}): PestSightingInput => ({
  bedId: BED,
  pest: { source: 'catalog', id: 'flea-beetles' },
  seenOn: '2026-06-09',
  severity: 'few',
  ...overrides,
});

describe('the pest lookup', () => {
  it("lists the bed's crops' pests first, then the rest, each A to Z, mixing the property's own", () => {
    const own: GardenPestDto[] = [{ id: 'p1', name: 'Earwigs', crops: ['kale'], sightings: 0 }];
    expect(pestLookup(catalog, own, ['kale']).map((p) => [p.name, p.source, p.attacksBed])).toEqual(
      [
        ['Aphids', 'catalog', true],
        ['Earwigs', 'property', true],
        ['Flea beetles', 'catalog', true],
        ['Tomato hornworm', 'catalog', false],
      ],
    );
    // A property's own pest has no aliases.
    expect(pestLookup([], own, [])[0]?.aliases).toEqual([]);
  });

  it("refuses a property pest named like a catalog pest, one of its aliases, or another of the property's", () => {
    const own: GardenPestDto[] = [{ id: 'p1', name: 'Earwigs', crops: ['kale'], sightings: 0 }];
    expect(pestNameProblem('flea BEETLE', catalog, own)).toMatch(
      /Flea beetles is already in the catalog/,
    );
    expect(pestNameProblem(' earwigs ', catalog, own)).toMatch(/already has a pest named Earwigs/);
    // Renaming a pest to its own name is fine.
    expect(pestNameProblem('Earwigs', catalog, own, 'p1')).toBeNull();
    expect(pestNameProblem('Slugs', catalog, own)).toBeNull();
  });

  it('is open to every member, and offers the bed’s pests first', async () => {
    const { service } = setup('viewer');
    expect((await service.lookup(GARDEN, 'u', BED))[0]?.attacksBed).toBe(true);
    // Without a bed, nothing is first: A to Z.
    expect((await service.lookup(GARDEN, 'u')).map((p) => p.name)[0]).toBe('Aphids');
  });
});

describe("a catalog pest's guidance", () => {
  it("gives the controls with the region for the property's country", async () => {
    const { service } = setup('viewer');
    const guidance = await service.guidance(GARDEN, 'u', 'flea-beetles');
    expect(guidance).toMatchObject({ id: 'flea-beetles', regionMatch: 'country' });
    expect(guidance.region?.controls.organic).toEqual(['Spinosad']);
  });

  it('still gives it where the catalog says the pest does not live, without another country’s products', async () => {
    const { service } = setup('owner', 'IE');
    const guidance = await service.guidance(GARDEN, 'u', 'flea-beetles');
    expect(guidance.controls.physical).toEqual(['Cover seedlings with row cover']);
    expect(guidance).toMatchObject({ region: null, regionMatch: 'none' });
  });

  it('answers "Pest not found" for a pest the catalog lacks, and hides it from strangers', async () => {
    await expect(setup().service.guidance(GARDEN, 'u', 'earwigs')).rejects.toThrow(
      'Pest not found',
    );
    await expect(setup(null).service.guidance(GARDEN, 'u', 'flea-beetles')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('recording a sighting', () => {
  it('stores a catalog pest sighting by the member, and names a pest marked not a problem again', async () => {
    const { service, restored } = setup();
    const sighting = await service.record(GARDEN, 'ann', seen({ note: '' }), TODAY);
    expect(sighting).toMatchObject({
      pest: { source: 'catalog', id: 'flea-beetles' },
      severity: 'few',
      note: null,
      recordedBy: 'ann',
    });
    expect(restored).toEqual(['flea-beetles']);
  });

  it("records one of the property's own pests, and doesn't touch not-a-problem marks for it", async () => {
    const { service, restored } = setup();
    const earwigs = await service.addPest(GARDEN, 'ann', { name: 'Earwigs', crops: ['kale'] });
    const sighting = await service.record(
      GARDEN,
      'ann',
      seen({ pest: { source: 'property', id: earwigs.id }, plantingId: KALE_PLANTING }),
      TODAY,
    );
    expect(sighting).toMatchObject({
      pest: { source: 'property', id: earwigs.id },
      plantingId: KALE_PLANTING,
    });
    expect(restored).toEqual([]);
  });

  it('refuses a pest that is not in the catalog or not this property’s', async () => {
    const { service } = setup();
    await expect(
      service.record(GARDEN, 'ann', seen({ pest: { source: 'catalog', id: 'slugs' } }), TODAY),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Pest not found' });
    await expect(
      service.record(
        GARDEN,
        'ann',
        seen({ pest: { source: 'property', id: 'not-a-uuid' } }),
        TODAY,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.record(
        GARDEN,
        'ann',
        seen({ pest: { source: 'property', id: '00000000-0000-4000-8000-00000000ffff' } }),
        TODAY,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a bed or planting the property does not have, and a planting in another bed', async () => {
    const { service } = setup();
    await expect(
      service.record(GARDEN, 'ann', seen({ bedId: 'elsewhere' }), TODAY),
    ).rejects.toMatchObject({ message: 'Bed not found' });
    await expect(
      service.record(
        GARDEN,
        'ann',
        seen({ plantingId: '00000000-0000-4000-8000-00000000ffff' }),
        TODAY,
      ),
    ).rejects.toMatchObject({ message: 'Planting not found' });
    await expect(
      service.record(GARDEN, 'ann', seen({ bedId: 'bed-2', plantingId: KALE_PLANTING }), TODAY),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'That planting is not in this bed',
    });
  });

  it('accepts a day up to tomorrow, for members a time zone ahead, but not later', async () => {
    const { service } = setup();
    await expect(
      service.record(GARDEN, 'ann', seen({ seenOn: '2026-06-11' }), TODAY),
    ).resolves.toBeTruthy();
    await expect(
      service.record(GARDEN, 'ann', seen({ seenOn: '2026-06-12' }), TODAY),
    ).rejects.toMatchObject({ message: 'The day seen cannot be in the future' });
  });

  it('lets viewers read sightings but not record them, and hides the property from strangers', async () => {
    await expect(setup('viewer').service.record(GARDEN, 'v', seen(), TODAY)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      message: 'Viewers cannot record pests',
    });
    await expect(setup('viewer').service.listSightings(GARDEN, 'v')).resolves.toEqual([]);
    await expect(setup(null).service.listSightings(GARDEN, 's')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Garden not found',
    });
  });
});

describe('changing and deleting a sighting', () => {
  it('changes how bad it was and its note, and deletes it', async () => {
    const { service, sightings } = setup();
    const { id } = await service.record(GARDEN, 'ann', seen(), TODAY);
    expect(
      await service.changeSighting(
        GARDEN,
        'ann',
        { id: id, patch: { severity: 'damaging', note: '' } },
        TODAY,
      ),
    ).toMatchObject({ severity: 'damaging', note: null });
    await expect(
      service.changeSighting(GARDEN, 'ann', { id: id, patch: { seenOn: '2026-07-01' } }, TODAY),
    ).rejects.toMatchObject({ message: 'The day seen cannot be in the future' });

    await service.deleteSighting(GARDEN, 'ann', id);
    expect(sightings).toEqual([]);
  });

  it('answers "Sighting not found" for an id the property does not have', async () => {
    const { service } = setup();
    await expect(
      service.changeSighting(GARDEN, 'ann', { id: 'x', patch: { severity: 'few' } }, TODAY),
    ).rejects.toMatchObject({
      message: 'Sighting not found',
    });
    await expect(service.deleteSighting(GARDEN, 'ann', 'x')).rejects.toMatchObject({
      message: 'Sighting not found',
    });
  });
});

describe("a property's own pests", () => {
  it('adds one with its crops, without repeats, and lists it with its sighting count', async () => {
    const { service } = setup();
    const pest = await service.addPest(GARDEN, 'ann', {
      name: ' Earwigs ',
      crops: ['kale', 'kale'],
    });
    expect(pest).toMatchObject({ name: 'Earwigs', crops: ['kale'], sightings: 0 });
    expect(await service.listGardenPests(GARDEN, 'ann')).toHaveLength(1);
  });

  it('refuses an unknown crop and a name the catalog or property already has', async () => {
    const { service } = setup();
    await expect(
      service.addPest(GARDEN, 'ann', { name: 'Earwigs', crops: ['okra'] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'Unknown crop: okra' });
    await expect(
      service.addPest(GARDEN, 'ann', { name: 'aphids', crops: ['kale'] }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await service.addPest(GARDEN, 'ann', { name: 'Earwigs', crops: ['kale'] });
    await expect(
      service.addPest(GARDEN, 'ann', { name: 'EARWIGS', crops: ['kale'] }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('renames one and changes its crops, keeping its own name allowed', async () => {
    const { service } = setup();
    const { id } = await service.addPest(GARDEN, 'ann', { name: 'Earwigs', crops: ['kale'] });
    expect(
      await service.changePest(GARDEN, 'ann', id, { name: 'Earwigs', crops: ['tomato'] }),
    ).toMatchObject({ name: 'Earwigs', crops: ['tomato'] });
    await expect(
      service.changePest(GARDEN, 'ann', 'not-a-uuid', { name: 'X', crops: ['kale'] }),
    ).rejects.toMatchObject({ message: 'Pest not found' });
  });

  it('refuses deleting one that sightings name, saying how many, and deletes one that none do', async () => {
    const { service, own } = setup();
    const used = await service.addPest(GARDEN, 'ann', { name: 'Earwigs', crops: ['kale'] });
    await service.record(GARDEN, 'ann', seen({ pest: { source: 'property', id: used.id } }), TODAY);
    await expect(service.deletePest(GARDEN, 'ann', used.id)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'This pest has 1 sighting; delete them first',
    });

    const unused = await service.addPest(GARDEN, 'ann', { name: 'Pill bugs', crops: ['kale'] });
    await service.deletePest(GARDEN, 'ann', unused.id);
    expect(own.map((p) => p.name)).toEqual(['Earwigs']);
    await expect(service.deletePest(GARDEN, 'ann', unused.id)).rejects.toMatchObject({
      message: 'Pest not found',
    });
  });

  it('lets only owners and collaborators add, change, or delete them', async () => {
    const { service } = setup('viewer');
    await expect(
      service.addPest(GARDEN, 'v', { name: 'Earwigs', crops: ['kale'] }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(service.listGardenPests(GARDEN, 'v')).resolves.toEqual([]);
  });
});

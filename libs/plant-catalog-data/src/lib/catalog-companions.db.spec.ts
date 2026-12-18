// Repository integration tests against a real PostgreSQL (PGlite): dataset
// companion pairs and how an import replaces them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CatalogCompanionRepository,
  type CatalogCompanionInput,
} from './catalog-companion-repository';
import { PipelineRunRepository, type PublishPlantInput } from './pipeline-run-repository';
import { createTestDb, type TestDb } from '@hedgerow/database/testing';

let t: TestDb;
let pairs: CatalogCompanionRepository;
let runs: PipelineRunRepository;

beforeAll(async () => {
  t = await createTestDb();
  pairs = new CatalogCompanionRepository(t.db);
  runs = new PipelineRunRepository(t.db);
});
afterAll(() => t.close());

const plant = (key: string, cropId: string, cultivar: string | null = null): PublishPlantInput => ({
  varietyKey: `dataset:${key}`,
  commonName: cropId === 'tomato' ? 'Tomato' : cropId === 'basil' ? 'Basil' : 'Potato',
  species: 'Testus plantus',
  cultivar,
  plantType: 'vegetable',
  zoneMin: 1,
  zoneMax: 13,
  sunRequirements: 'Full sun',
  waterNeeds: 'Moderate',
  daysToMaturity: 60,
  spacingInches: 12,
  provider: 'dataset',
  providerExternalId: key,
  cropId,
  sourceLinks: [{ sourceId: 'dataset', externalId: key }],
});

const basilTomato: CatalogCompanionInput = {
  crops: ['basil', 'tomato'],
  kind: 'helps',
  benefits: ['deters-pests'],
  evidence: 'research',
  reason: 'Basil reduced thrips on tomatoes.',
  reference: 'Mutisya et al. (2016)',
  shownIn: [{ where: 'Greenhouse', zones: null }],
};
const tomatoPotato: CatalogCompanionInput = {
  crops: ['tomato', 'potato'],
  kind: 'hinders',
  benefits: ['shares-pests'],
  evidence: 'extension',
  reason: 'Both get late blight.',
  reference: 'UMN',
  shownIn: [{ where: 'Minnesota, USA', zones: { min: 3, max: 5 } }],
};

const catalog = [
  plant('tomato', 'tomato'),
  plant('tomato-cherry', 'tomato', 'Cherry'),
  plant('basil', 'basil'),
  plant('potato', 'potato'),
];

async function publish(plants: PublishPlantInput[], companions: CatalogCompanionInput[]) {
  const run = await runs.insertRunning('operator');
  await runs.publish({
    runId: run.id,
    status: 'succeeded',
    errorMessage: null,
    plants,
    deprecateKeys: [],
    companions,
    plantsReactivated: 0,
    recordsRejected: 0,
    sources: [],
    merges: [],
    catalogHash: null,
  });
}

describe('catalog companion pairs', () => {
  it('an import replaces the pairs, and an unchanged run leaves them', async () => {
    await publish(catalog, [basilTomato]);
    expect((await pairs.listForCrops(['tomato'])).map((p) => p.cropId)).toEqual(['basil']);

    await publish(catalog, [basilTomato, tomatoPotato]);
    // An unchanged run writes no plants, so it must not wipe the pairs.
    await publish([], []);

    const tomato = await pairs.listForCrops(['tomato']);
    expect(tomato.map((p) => [p.cropId, p.name, p.kind]).sort()).toEqual([
      ['basil', 'Basil', 'helps'],
      ['potato', 'Potato', 'hinders'],
    ]);
    // Seen from basil, the same pair names tomato.
    expect(await pairs.listForCrops(['basil'])).toEqual([
      expect.objectContaining({ cropId: 'tomato', name: 'Tomato', fromCropId: 'basil' }),
    ]);
    expect(await pairs.listForCrops([])).toEqual([]);
    expect(await pairs.listForCrops(['okra'])).toEqual([]);
  });
});

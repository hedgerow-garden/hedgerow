// Repository integration tests against a real PostgreSQL (PGlite): dataset
// pests, how an import replaces them, and the crops they are found by.
import type { CatalogPestDto } from '@hedgerow/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CatalogPestRepository } from './catalog-pest-repository';
import { PipelineRunRepository, type PublishPlantInput } from './pipeline-run-repository';
import { createTestDb, type TestDb } from '@hedgerow/database/testing';

let t: TestDb;
let pests: CatalogPestRepository;
let runs: PipelineRunRepository;

beforeAll(async () => {
  t = await createTestDb();
  pests = new CatalogPestRepository(t.db);
  runs = new PipelineRunRepository(t.db);
});
afterAll(() => t.close());

const potato: PublishPlantInput = {
  varietyKey: 'dataset:potato',
  commonName: 'Potato',
  species: 'Solanum tuberosum',
  cultivar: null,
  plantType: 'vegetable',
  zoneMin: 1,
  zoneMax: 13,
  sunRequirements: 'Full sun',
  waterNeeds: 'Moderate',
  daysToMaturity: 90,
  spacingInches: 12,
  provider: 'dataset',
  providerExternalId: 'potato',
  cropId: 'potato',
  sourceLinks: [{ sourceId: 'dataset', externalId: 'potato' }],
};

const none = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };
const beetle: CatalogPestDto = {
  id: 'colorado-potato-beetle',
  name: 'Colorado potato beetle',
  aliases: ['potato bug'],
  scientificName: 'Leptinotarsa decemlineata',
  kind: 'insect',
  crops: ['potato', 'eggplant'],
  signs: 'Striped beetles and red larvae eat leaves.',
  scoutStages: ['seedling', 'vegetative'],
  controls: { ...none, physical: ['Hand-pick.'] },
  occursIn: ['US', 'CA'],
  regions: [
    {
      where: 'Minnesota, USA',
      country: 'US',
      zones: { min: 3, max: 5 },
      when: 'Late spring.',
      threshold: null,
      controls: { ...none, organic: ['Spinosad.'] },
      reference: 'UMN Extension',
    },
  ],
};
const aphids: CatalogPestDto = { ...beetle, id: 'aphids', name: 'Aphids', crops: ['lettuce'] };

async function publish(plants: PublishPlantInput[], list: CatalogPestDto[] | undefined) {
  const run = await runs.insertRunning('operator');
  await runs.publish({
    runId: run.id,
    status: 'succeeded',
    errorMessage: null,
    plants,
    deprecateKeys: [],
    companions: [],
    ...(list ? { pests: list } : {}),
    plantsReactivated: 0,
    recordsRejected: 0,
    sources: [],
    merges: [],
    catalogHash: null,
  });
}

describe('catalog pests', () => {
  it('an import replaces the pests, and an unchanged run leaves them', async () => {
    await publish([potato], [beetle, aphids]);
    expect(await pests.listForCrops(['potato'])).toEqual([beetle]);
    expect((await pests.listForCrops(['potato', 'lettuce'])).map((p) => p.id)).toEqual([
      'aphids',
      'colorado-potato-beetle',
    ]);
    // Nothing to write: the pests stay.
    await publish([], undefined);
    expect(await pests.listForCrops(['lettuce'])).toHaveLength(1);
    // A new catalog without aphids drops them.
    await publish([potato], [beetle]);
    expect(await pests.listForCrops(['lettuce'])).toEqual([]);
    expect(await pests.listForCrops([])).toEqual([]);
  });

  it('names catalog pests by id', async () => {
    await publish([potato], [beetle, aphids]);
    expect(await pests.namesFor(['colorado-potato-beetle', 'aphids', 'dragons'])).toEqual([
      { id: 'aphids', name: 'Aphids' },
      { id: 'colorado-potato-beetle', name: 'Colorado potato beetle' },
    ]);
    expect(await pests.namesFor([])).toEqual([]);
  });

  it('reads one catalog pest whole, or null for one it lacks', async () => {
    await publish([potato], [beetle]);
    expect(await pests.get('colorado-potato-beetle')).toEqual(beetle);
    expect(await pests.get('earwigs')).toBeNull();
  });
});

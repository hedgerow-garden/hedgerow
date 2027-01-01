import { describe, expect, it } from 'vitest';
import type { LayoutPlantingDto } from '@hedgerow/shared-types';
import { bedSeedNeeds, seedsToSow } from './seed-needs';

type Planting = Parameters<typeof bedSeedNeeds>[0][number];

const carrot = (over: Partial<Planting> = {}): Planting => ({
  plantId: 'carrot',
  commonName: 'Carrot',
  cultivar: null,
  startMethod: 'direct_seed',
  plantedOn: null,
  seeding: {
    seedsPerGram: { min: 660, max: 880 },
    minGerminationPercent: 55,
    viabilityYears: 3,
  },
  ...over,
});

const many = (n: number, over: Partial<Planting> = {}) =>
  Array.from({ length: n }, () => carrot(over));

describe('seedsToSow', () => {
  it('sows enough that the expected share comes up, rounding up', () => {
    expect(seedsToSow(100, 80)).toBe(125);
    expect(seedsToSow(7, 70)).toBe(10);
    expect(seedsToSow(1, 55)).toBe(2);
  });

  it('counts one seed per plant when the germination is unknown', () => {
    expect(seedsToSow(12, null)).toBe(12);
  });
});

describe('bedSeedNeeds', () => {
  it('adds up a crop’s unsown direct seedings and weighs them at the fewest seeds per gram', () => {
    expect(bedSeedNeeds(many(110))).toEqual([
      {
        plantId: 'carrot',
        commonName: 'Carrot',
        cultivar: null,
        plants: 110,
        seeds: 200,
        grams: 200 / 660,
        germinationPercent: 55,
      },
    ]);
  });

  it('leaves out transplants and plantings already sown', () => {
    const plantings = [
      carrot(),
      carrot({ plantedOn: '2026-04-01' }),
      carrot({ startMethod: 'transplant' }),
    ];
    expect(bedSeedNeeds(plantings).map((need) => need.plants)).toEqual([1]);
  });

  it('keeps a variety apart from its crop, A to Z', () => {
    const plantings = [
      carrot({ plantId: 'nantes', cultivar: 'Nantes' }),
      carrot({ plantId: 'beet', commonName: 'Beet' }),
      carrot(),
    ];
    expect(bedSeedNeeds(plantings).map((need) => need.plantId)).toEqual([
      'beet',
      'carrot',
      'nantes',
    ]);
  });

  it('gives a seed count but no weight when the catalog has no seed facts', () => {
    const [need] = bedSeedNeeds(many(3, { seeding: null }));
    expect(need).toMatchObject({ plants: 3, seeds: 3, grams: null, germinationPercent: null });
  });

  it('gives no weight for a planting saved before the plan carried seed facts', () => {
    const drawn: Pick<LayoutPlantingDto, keyof Planting> = carrot({ seeding: undefined });
    expect(bedSeedNeeds([drawn])[0]?.grams).toBeNull();
  });
});

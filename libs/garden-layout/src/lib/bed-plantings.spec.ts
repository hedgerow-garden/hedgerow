import type { LayoutPlantingDto, PlantSummaryDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import {
  directSeedPlanting,
  plannedForBed,
  treePlanting,
  waitingTransplants,
} from './bed-plantings';

const carrot: PlantSummaryDto = {
  id: 'carrot',
  commonName: 'Carrot',
  species: 'Daucus carota',
  cultivar: 'Nantes',
  plantType: 'vegetable',
  zoneMin: 3,
  zoneMax: 10,
  spacingInches: 3,
  illustrationUrl: null,
};
const apple: PlantSummaryDto = {
  ...carrot,
  id: 'apple',
  commonName: 'Apple',
  species: 'Malus domestica',
  cultivar: null,
  plantType: 'tree',
  spacingInches: 180,
  rootstockSpacingInches: { dwarf: 96, semiDwarf: 144, standard: 300 },
  namedRootstocks: [
    {
      id: 'm9',
      name: 'M.9',
      sizeClass: 'dwarf',
      sizePercent: null,
      spacingInches: 90,
      support: null,
      notes: null,
    },
  ],
  family: 'Rose',
};
const planting = (over: Partial<LayoutPlantingDto>): LayoutPlantingDto => ({
  id: 'p',
  plantId: 'carrot',
  commonName: 'Carrot',
  species: 'Daucus carota',
  cultivar: null,
  plantType: 'vegetable',
  status: 'active',
  bedId: null,
  spacingInches: 3,
  startMethod: 'direct_seed',
  indoorStartedOn: null,
  placement: null,
  ...over,
});

describe('directSeedPlanting', () => {
  it('sows a catalog plant at a point in the bed, with the plant’s spacing', () => {
    const sown = directSeedPlanting(carrot, { id: 'n', bedId: 'b1', at: { x: 12, y: 6 } });
    expect(sown).toMatchObject({
      id: 'n',
      plantId: 'carrot',
      cultivar: 'Nantes',
      family: null,
      bedId: 'b1',
      startMethod: 'direct_seed',
      spacingInches: 3,
      placement: { plantingId: 'n', bedId: 'b1', xInches: 12, yInches: 6 },
    });
  });
});

describe('treePlanting', () => {
  it('takes the spacing of a named rootstock', () => {
    const tree = treePlanting(apple, { id: 't', bedId: 'b1', rootstock: 'M.9' });
    expect(tree).toMatchObject({
      rootstock: 'M.9',
      spacingInches: 90,
      life: 'tree',
      family: 'Rose',
      placement: null,
    });
  });

  it('falls back to semi-dwarf for a rootstock the tree is not sold on', () => {
    const tree = treePlanting(apple, { id: 't', bedId: 'b1', rootstock: 'G.41' });
    expect(tree).toMatchObject({ rootstock: 'Semi-dwarf', spacingInches: 144 });
  });
});

describe('waitingTransplants', () => {
  it('lists transplants not yet in a bed', () => {
    const placed = { plantingId: 'in', bedId: 'b1', xInches: 0, yInches: 0 };
    const list = waitingTransplants([
      planting({ id: 'waiting', startMethod: 'transplant' }),
      planting({ id: 'in', startMethod: 'transplant', placement: placed }),
      planting({ id: 'seed' }),
    ]);
    expect(list.map((p) => p.id)).toEqual(['waiting']);
  });
});

describe('plannedForBed', () => {
  it('lists planned seeds meant for no bed or this one, not sown or in a tray', () => {
    const list = plannedForBed(
      [
        planting({ id: 'free' }),
        planting({ id: 'mine', bedId: 'b1' }),
        planting({ id: 'theirs', bedId: 'b2' }),
        planting({ id: 'sown', plantedOn: '2026-05-01' }),
        planting({ id: 'tray', trayId: 'tr' }),
        planting({ id: 'transplant', startMethod: 'transplant' }),
      ],
      'b1',
    );
    expect(list.map((p) => p.id)).toEqual(['free', 'mine']);
  });
});

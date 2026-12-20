import type {
  BedGeometryDto,
  GardenLayoutDto,
  LayoutWalkwayDto,
  LayoutPlantingDto,
  SoilTestDto,
} from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { fitWalkwayToPlot, fitBedToPlot, withoutBed, withSoilTest } from './layout-edits';

const plot = { x: 0, y: 0, w: 240, h: 120 };
const geo = (over: Partial<BedGeometryDto> = {}): BedGeometryDto => ({
  originXInches: 0,
  originYInches: 0,
  lengthInches: 96,
  widthInches: 48,
  orientation: 0,
  ...over,
});
const planting = (over: Partial<LayoutPlantingDto>): LayoutPlantingDto => ({
  id: 'p',
  plantId: 'plant',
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
const soilTest = (over: Partial<SoilTestDto>): SoilTestDto => ({
  id: 't',
  areaId: null,
  bedId: null,
  testedOn: '2026-04-01',
  lab: null,
  ph: 6.5,
  organicMatterPct: null,
  nitrogen: null,
  phosphorus: null,
  potassium: null,
  recommendations: null,
  ...over,
});
const layout = (over: Partial<GardenLayoutDto>): GardenLayoutDto =>
  ({ beds: [], areas: [], plantings: [], ...over }) as GardenLayoutDto;

describe('fitBedToPlot', () => {
  it('leaves a bed as it is when the garden has no size', () => {
    const bed = geo({ originXInches: -50 });
    expect(fitBedToPlot(bed, null, true)).toBe(bed);
  });

  it('moves a bed past the garden edge back inside, keeping its size', () => {
    expect(fitBedToPlot(geo({ originXInches: 200, originYInches: -10 }), plot, false)).toEqual(
      geo({ originXInches: 144, originYInches: 0 }),
    );
  });

  it('shrinks a resized bed to the half foot that still fits', () => {
    expect(fitBedToPlot(geo({ originXInches: 180, lengthInches: 100 }), plot, true)).toEqual(
      geo({ originXInches: 180, lengthInches: 60 }),
    );
  });

  it('keeps length along the bed when it is turned a quarter', () => {
    const turned = geo({ originYInches: 100, lengthInches: 96, orientation: 90 });
    expect(fitBedToPlot(turned, plot, false)).toEqual(
      geo({ originYInches: 24, lengthInches: 96, orientation: 90 }),
    );
  });
});

describe('fitWalkwayToPlot', () => {
  const path: LayoutWalkwayDto = {
    id: 'a',
    name: 'Path',
    originXInches: 230,
    originYInches: 0,
    lengthInches: 31,
    widthInches: 24,
  };

  it('leaves a walkway as it is when the garden has no size', () => {
    expect(fitWalkwayToPlot(path, null, true)).toBe(path);
  });

  it('snaps a resized walkway to the half foot and shrinks it to fit', () => {
    expect(fitWalkwayToPlot(path, plot, true)).toEqual({
      ...path,
      originXInches: 228,
      lengthInches: 6,
    });
  });

  it('moves an unchanged walkway inside without resizing it', () => {
    expect(fitWalkwayToPlot(path, plot, false)).toEqual({ ...path, originXInches: 204 });
  });
});

describe('withoutBed', () => {
  it('drops the bed and what was sown in it, and sends its transplants back to waiting', () => {
    const placement = { plantingId: 't', bedId: 'b1', xInches: 6, yInches: 6 };
    const result = withoutBed(
      layout({
        beds: [
          { id: 'b1', name: 'North', geometry: null },
          { id: 'b2', name: 'South', geometry: null },
        ],
        plantings: [
          planting({ id: 'sown', bedId: 'b1' }),
          planting({ id: 't', startMethod: 'transplant', placement }),
          planting({ id: 'other', bedId: 'b2' }),
        ],
      }),
      'b1',
    );
    expect(result.beds.map((b) => b.id)).toEqual(['b2']);
    expect(result.plantings.map((p) => [p.id, p.bedId, p.placement])).toEqual([
      ['t', null, null],
      ['other', 'b2', null],
    ]);
  });
});

describe('withSoilTest', () => {
  it('replaces a bed’s latest test', () => {
    const older = soilTest({ id: 'old', bedId: 'b1' });
    const newer = soilTest({ id: 'new', bedId: 'b1' });
    const result = withSoilTest(
      layout({
        beds: [
          { id: 'b1', name: 'North', geometry: null, soilTest: older },
          { id: 'b2', name: 'South', geometry: null },
        ],
      }),
      { bedId: 'b1' },
      (current) => (current === older ? newer : null),
    );
    expect(result.beds.map((b) => b.soilTest ?? null)).toEqual([newer, null]);
  });

  it('replaces an area’s latest test and keeps other areas’ tests', () => {
    const veg = soilTest({ id: 'veg', areaId: 'veg' });
    const fruit = soilTest({ id: 'fruit', areaId: 'fruit' });
    const next = soilTest({ id: 'veg2', areaId: 'veg' });
    const result = withSoilTest(
      layout({ areaSoilTests: [veg, fruit] }),
      { areaId: 'veg' },
      (current) => (current === veg ? next : null),
    );
    expect(result.areaSoilTests).toEqual([fruit, next]);
  });

  it('drops an area’s test when none is left', () => {
    const result = withSoilTest(layout({}), { areaId: 'veg' }, () => null);
    expect(result.areaSoilTests).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import type { LayoutBedDto, LayoutPlantingDto } from '@hedgerow/shared-types';
import { classifyGesture, hitTestPlan, isClickNotDrag } from './hit-test';

const bed: LayoutBedDto = {
  id: 'bed-1',
  name: 'East',
  geometry: {
    originXInches: 0,
    originYInches: 0,
    lengthInches: 96,
    widthInches: 48,
    orientation: 0,
  },
};

const planting: LayoutPlantingDto = {
  id: 'p1',
  plantId: 'plant',
  commonName: 'Tomato',
  species: 'Solanum',
  cultivar: null,
  plantType: 'vegetable',
  status: 'active',
  bedId: 'bed-1',
  spacingInches: 24,
  startMethod: 'direct_seed',
  indoorStartedOn: null,
  placement: { plantingId: 'p1', bedId: 'bed-1', xInches: 20, yInches: 20 },
};

describe('hitTestPlan', () => {
  it('hits a planting footprint before the bed body', () => {
    expect(
      hitTestPlan({ beds: [bed], plantings: [planting], point: { x: 20, y: 20 }, handleInches: 8 }),
    ).toEqual({
      kind: 'planting',
      plantingId: 'p1',
    });
  });

  it('hits the bed, not the mark, when includePlantings is false', () => {
    expect(
      hitTestPlan({
        beds: [bed],
        plantings: [planting],
        walkways: [],
        point: { x: 20, y: 20 },
        handleInches: 8,
        includePlantings: false,
      }),
    ).toEqual({
      kind: 'bed',
      bedId: 'bed-1',
    });
  });

  it('hits the southeast resize handle before the bed body', () => {
    expect(
      hitTestPlan({ beds: [bed], plantings: [], point: { x: 95, y: 47 }, handleInches: 8 }),
    ).toEqual({
      kind: 'bed-handle',
      bedId: 'bed-1',
    });
  });

  it('hits the bed body when not on a planting or handle', () => {
    expect(
      hitTestPlan({ beds: [bed], plantings: [planting], point: { x: 80, y: 10 }, handleInches: 8 }),
    ).toEqual({
      kind: 'bed',
      bedId: 'bed-1',
    });
  });

  it('returns empty outside beds', () => {
    expect(
      hitTestPlan({
        beds: [bed],
        plantings: [planting],
        point: { x: 200, y: 200 },
        handleInches: 8,
      }),
    ).toEqual({ kind: 'empty' });
  });

  it('hits walkway handle, then walkway body, then bed handle, then bed', () => {
    const walkway = {
      id: 'path',
      name: 'Path',
      originXInches: 90,
      originYInches: 40,
      lengthInches: 24,
      widthInches: 16,
    };
    expect(
      hitTestPlan({
        beds: [bed],
        plantings: [],
        walkways: [walkway],
        point: { x: 113, y: 55 },
        handleInches: 8,
      }),
    ).toEqual({
      kind: 'walkway-handle',
      walkwayId: 'path',
    });
    expect(
      hitTestPlan({
        beds: [bed],
        plantings: [],
        walkways: [walkway],
        point: { x: 100, y: 48 },
        handleInches: 8,
      }),
    ).toEqual({
      kind: 'walkway',
      walkwayId: 'path',
    });
    expect(
      hitTestPlan({
        beds: [bed],
        plantings: [],
        walkways: [],
        point: { x: 95, y: 47 },
        handleInches: 8,
      }),
    ).toEqual({
      kind: 'bed-handle',
      bedId: 'bed-1',
    });
    expect(
      hitTestPlan({
        beds: [bed],
        plantings: [],
        walkways: [walkway],
        point: { x: 10, y: 10 },
        handleInches: 8,
      }),
    ).toEqual({
      kind: 'bed',
      bedId: 'bed-1',
    });
  });
});

describe('classifyGesture', () => {
  it('pans when the gesture starts on empty space', () => {
    expect(classifyGesture({ kind: 'empty' })).toBe('pan');
  });

  it('moves a planting when the gesture starts on a planting', () => {
    expect(classifyGesture({ kind: 'planting', plantingId: 'p1' })).toBe('move-planting');
  });

  it('moves or resizes a bed from body and handle hits', () => {
    expect(classifyGesture({ kind: 'bed', bedId: 'bed-1' })).toBe('move-bed');
    expect(classifyGesture({ kind: 'bed-handle', bedId: 'bed-1' })).toBe('resize-bed');
  });

  it('moves or resizes a walkway from body and handle hits', () => {
    expect(classifyGesture({ kind: 'walkway', walkwayId: 'path' })).toBe('move-walkway');
    expect(classifyGesture({ kind: 'walkway-handle', walkwayId: 'path' })).toBe('resize-walkway');
  });
});

describe('isClickNotDrag', () => {
  it('treats a small move as a click so Overview can open Bed View', () => {
    expect(isClickNotDrag({ x: 10, y: 10 }, { x: 12, y: 11 })).toBe(true);
    expect(isClickNotDrag({ x: 10, y: 10 }, { x: 20, y: 20 })).toBe(false);
  });
});

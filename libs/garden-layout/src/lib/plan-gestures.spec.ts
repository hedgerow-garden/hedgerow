import { describe, expect, it } from 'vitest';
import type { LayoutWalkwayDto, LayoutBedDto, LayoutPlantingDto } from '@hedgerow/shared-types';
import { dragPreview, startDrag, type DragStart, type PlanDrag } from './plan-gestures';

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

const turnedBed: LayoutBedDto = {
  id: 'bed-2',
  name: 'West',
  geometry: {
    originXInches: 200,
    originYInches: 0,
    lengthInches: 96,
    widthInches: 48,
    orientation: 90,
  },
};

const walkway: LayoutWalkwayDto = {
  id: 'path-1',
  name: 'Path',
  originXInches: 0,
  originYInches: 120,
  lengthInches: 96,
  widthInches: 24,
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

const plot = { x: -36, y: -36, w: 400, h: 240 };

/** An editor, online, on the full planner, pressing at `plan`. */
function pressAt(plan: { x: number; y: number }, overrides: Partial<DragStart> = {}): DragStart {
  return {
    beds: [bed, turnedBed],
    walkways: [walkway],
    plantings: [planting],
    plan,
    client: { x: 500, y: 300 },
    handleInches: 8,
    canEdit: true,
    online: true,
    allowBedGeometry: true,
    allowPlantingDrag: true,
    placing: false,
    ...overrides,
  };
}

describe('startDrag', () => {
  it('places a chosen plant on pointer up instead of panning', () => {
    expect(startDrag(pressAt({ x: 300, y: 200 }, { placing: true }))).toEqual({
      type: 'place-catalog',
    });
  });

  it('starts nothing that would change the plan while offline', () => {
    expect(startDrag(pressAt({ x: 300, y: 200 }, { placing: true, online: false }))).toBe(
      'offline',
    );
    expect(startDrag(pressAt({ x: 60, y: 40 }, { online: false }))).toBe('offline');
  });

  it('still pans an offline plan from empty ground', () => {
    expect(startDrag(pressAt({ x: 300, y: 200 }, { online: false }))).toEqual({
      type: 'pan',
      lastX: 500,
      lastY: 300,
    });
  });

  it('picks up a planting, remembering where it was', () => {
    expect(startDrag(pressAt({ x: 20, y: 20 }))).toEqual({
      type: 'move-planting',
      plantingId: 'p1',
      before: planting,
    });
  });

  it('moves the bed under a planting when plantings cannot be dragged', () => {
    expect(startDrag(pressAt({ x: 20, y: 20 }, { allowPlantingDrag: false }))).toMatchObject({
      type: 'move-bed',
      bedId: 'bed-1',
    });
  });

  it('moves a bed from where it was grabbed', () => {
    expect(startDrag(pressAt({ x: 60, y: 40 }))).toEqual({
      type: 'move-bed',
      bedId: 'bed-1',
      startX: 60,
      startY: 40,
      originX: 0,
      originY: 0,
    });
  });

  it('resizes a bed from its corner handle, in plan size', () => {
    expect(startDrag(pressAt({ x: 246, y: 94 }))).toEqual({
      type: 'resize-bed',
      bedId: 'bed-2',
      startX: 246,
      startY: 94,
      length: 96,
      width: 48,
      planWidth: 48,
      planHeight: 96,
    });
  });

  it('moves and resizes a walkway', () => {
    expect(startDrag(pressAt({ x: 40, y: 130 }))).toMatchObject({
      type: 'move-walkway',
      walkwayId: 'path-1',
    });
    expect(startDrag(pressAt({ x: 94, y: 142 }))).toMatchObject({
      type: 'resize-walkway',
      walkwayId: 'path-1',
      length: 96,
      width: 24,
    });
  });

  it('pans over beds and walkways on a view that keeps them fixed', () => {
    const fixed = { allowBedGeometry: false, allowPlantingDrag: false };
    expect(startDrag(pressAt({ x: 60, y: 40 }, fixed))).toMatchObject({ type: 'pan' });
    expect(startDrag(pressAt({ x: 246, y: 94 }, fixed))).toMatchObject({ type: 'pan' });
    expect(startDrag(pressAt({ x: 40, y: 130 }, fixed))).toMatchObject({ type: 'pan' });
  });

  it('lets a viewer press a bed, to open it, and pan anywhere else', () => {
    const viewer = { canEdit: false };
    expect(startDrag(pressAt({ x: 60, y: 40 }, viewer))).toMatchObject({ type: 'move-bed' });
    expect(startDrag(pressAt({ x: 40, y: 130 }, viewer))).toMatchObject({ type: 'pan' });
    expect(
      startDrag(pressAt({ x: 60, y: 40 }, { ...viewer, allowBedGeometry: false })),
    ).toMatchObject({ type: 'pan' });
  });
});

describe('dragPreview', () => {
  const plan = {
    beds: [bed, turnedBed],
    walkways: [walkway],
    plot,
    canEdit: true,
    allowBedGeometry: true,
  };

  it('keeps the grabbed point under the pointer, snapped to the half foot', () => {
    const drag: PlanDrag = {
      type: 'move-bed',
      bedId: 'bed-1',
      startX: 60,
      startY: 40,
      originX: 0,
      originY: 0,
    };
    expect(dragPreview(drag, { x: 74, y: 47 }, plan)).toEqual({
      kind: 'bed',
      bedId: 'bed-1',
      geometry: { ...bed.geometry, originXInches: 12, originYInches: 6 },
    });
  });

  it('keeps a moved bed inside the plot', () => {
    const drag: PlanDrag = {
      type: 'move-bed',
      bedId: 'bed-1',
      startX: 60,
      startY: 40,
      originX: 0,
      originY: 0,
    };
    const preview = dragPreview(drag, { x: -500, y: 40 }, plan);
    expect(preview).toMatchObject({ kind: 'bed', geometry: { originXInches: -36 } });
  });

  it('moves nothing for someone who cannot edit, or on a fixed view', () => {
    const drag: PlanDrag = {
      type: 'move-bed',
      bedId: 'bed-1',
      startX: 60,
      startY: 40,
      originX: 0,
      originY: 0,
    };
    expect(dragPreview(drag, { x: 90, y: 40 }, { ...plan, canEdit: false })).toBeNull();
    expect(dragPreview(drag, { x: 90, y: 40 }, { ...plan, allowBedGeometry: false })).toBeNull();
    const walkwayDrag: PlanDrag = { ...drag, type: 'move-walkway', walkwayId: 'path-1' };
    expect(dragPreview(walkwayDrag, { x: 90, y: 40 }, { ...plan, canEdit: false })).toBeNull();
  });

  it('resizes a turned bed along its own length and width', () => {
    const drag: PlanDrag = {
      type: 'resize-bed',
      bedId: 'bed-2',
      startX: 246,
      startY: 94,
      length: 96,
      width: 48,
      planWidth: 48,
      planHeight: 96,
    };
    expect(dragPreview(drag, { x: 258, y: 130 }, plan)).toMatchObject({
      kind: 'bed',
      geometry: { lengthInches: 132, widthInches: 60, orientation: 90 },
    });
  });

  it('moves and resizes a walkway', () => {
    const move: PlanDrag = {
      type: 'move-walkway',
      walkwayId: 'path-1',
      startX: 40,
      startY: 130,
      originX: 0,
      originY: 120,
    };
    expect(dragPreview(move, { x: 52, y: 130 }, plan)).toEqual({
      kind: 'walkway',
      walkway: { ...walkway, originXInches: 12 },
    });
    const resize: PlanDrag = {
      type: 'resize-walkway',
      walkwayId: 'path-1',
      startX: 94,
      startY: 142,
      length: 96,
      width: 24,
    };
    expect(dragPreview(resize, { x: 106, y: 154 }, plan)).toEqual({
      kind: 'walkway',
      walkway: { ...walkway, lengthInches: 108, widthInches: 36 },
    });
  });

  it('previews nothing for a pan, or for a shape that is gone', () => {
    expect(dragPreview({ type: 'pan', lastX: 0, lastY: 0 }, { x: 0, y: 0 }, plan)).toBeNull();
    const gone: PlanDrag = {
      type: 'resize-walkway',
      walkwayId: 'gone',
      startX: 0,
      startY: 0,
      length: 1,
      width: 1,
    };
    expect(dragPreview(gone, { x: 0, y: 0 }, plan)).toBeNull();
  });
});

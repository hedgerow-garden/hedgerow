import type {
  BedGeometryDto,
  LayoutWalkwayDto,
  LayoutBedDto,
  LayoutPlantingDto,
} from '@hedgerow/shared-types';
import { classifyGesture, hitTestPlan, type PlanHit } from './hit-test';
import { originFromGrabOffset } from './origin';
import { clampOriginToPlot, clampSizeToPlot, snapHalfFoot, type PlanFrame } from './plan-frame';
import { bedPlanSize } from './rotate';

type Point = { x: number; y: number };

/**
 * What a pointer drag on the plan is doing, from pointer down to pointer up.
 * `start*` and `origin*` are in plan inches; a pan's `last*` is in screen
 * pixels, as panning moves the view, not the plan.
 */
export type PlanDrag =
  | { type: 'pan'; lastX: number; lastY: number }
  /** A plant to place is chosen: pointer up places it, so the drag never pans. */
  | { type: 'place-catalog' }
  | { type: 'move-planting'; plantingId: string; before: LayoutPlantingDto }
  | {
      type: 'move-bed';
      bedId: string;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
    }
  | {
      type: 'resize-bed';
      bedId: string;
      startX: number;
      startY: number;
      length: number;
      width: number;
      planWidth: number;
      planHeight: number;
    }
  | {
      type: 'move-walkway';
      walkwayId: string;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
    }
  | {
      type: 'resize-walkway';
      walkwayId: string;
      startX: number;
      startY: number;
      length: number;
      width: number;
    };

/** The plan and the pointer at the moment it goes down. */
export interface DragStart {
  /** Beds as drawn, a bed being dragged included. */
  beds: LayoutBedDto[];
  /** Walkways as drawn. */
  walkways: LayoutWalkwayDto[];
  plantings: LayoutPlantingDto[];
  /** Where the pointer went down, in plan inches. */
  plan: Point;
  /** Where the pointer went down, in screen pixels. */
  client: Point;
  /** How far from a corner a resize handle reaches, in plan inches. */
  handleInches: number;
  /** Whether the member may change the plan. */
  canEdit: boolean;
  online: boolean;
  /** Whether beds and walkways can be moved and resized on this view. */
  allowBedGeometry: boolean;
  /** Whether plantings can be dragged on this view. */
  allowPlantingDrag: boolean;
  /** Whether a plant to place is chosen. */
  placing: boolean;
}

/**
 * Which drag a pointer down on the plan starts.
 *
 * @returns `'offline'` when the drag would change the plan and the device is
 *   offline, so nothing starts; `null` when the pointer hit something that is
 *   no longer there.
 */
export function startDrag(at: DragStart): PlanDrag | 'offline' | null {
  if (at.placing && at.allowPlantingDrag && at.canEdit) {
    return at.online ? { type: 'place-catalog' } : 'offline';
  }
  const hit = hitTestPlan({
    beds: at.beds,
    plantings: at.plantings,
    walkways: at.allowBedGeometry ? at.walkways : [],
    point: at.plan,
    handleInches: at.handleInches,
    includePlantings: at.allowPlantingDrag,
  });
  if (!at.canEdit) {
    // A viewer still clicks a bed to open it: a move that never moves.
    const onBed = hit.kind === 'bed' || hit.kind === 'bed-handle';
    return at.allowBedGeometry && onBed ? moveBed(at, hit.bedId) : panFrom(at);
  }
  if (classifyGesture(hit) !== 'pan' && !at.online) return 'offline';
  return editorDrag(at, hit);
}

function panFrom(at: DragStart): PlanDrag {
  return { type: 'pan', lastX: at.client.x, lastY: at.client.y };
}

/** What an editor's press on `hit` starts. */
function editorDrag(at: DragStart, hit: PlanHit): PlanDrag | null {
  const pan = panFrom(at);
  switch (hit.kind) {
    case 'empty':
      return pan;
    case 'planting': {
      // Only hit when plantings can be dragged (includePlantings above).
      const before = at.plantings.find((p) => p.id === hit.plantingId);
      return before ? { type: 'move-planting', plantingId: before.id, before } : null;
    }
    case 'bed-handle':
      return at.allowBedGeometry ? resizeBed(at, hit.bedId) : pan;
    case 'bed':
      return at.allowBedGeometry ? moveBed(at, hit.bedId) : pan;
    case 'walkway-handle':
      return at.allowBedGeometry ? resizeWalkway(at, hit.walkwayId) : pan;
    case 'walkway':
      return moveWalkway(at, hit.walkwayId);
  }
}

function moveBed(at: DragStart, bedId: string): PlanDrag | null {
  const geometry = at.beds.find((b) => b.id === bedId)?.geometry;
  if (!geometry) return null;
  return {
    type: 'move-bed',
    bedId,
    startX: at.plan.x,
    startY: at.plan.y,
    originX: geometry.originXInches,
    originY: geometry.originYInches,
  };
}

function resizeBed(at: DragStart, bedId: string): PlanDrag | null {
  const geometry = at.beds.find((b) => b.id === bedId)?.geometry;
  if (!geometry) return null;
  const size = bedPlanSize(geometry);
  return {
    type: 'resize-bed',
    bedId,
    startX: at.plan.x,
    startY: at.plan.y,
    length: geometry.lengthInches,
    width: geometry.widthInches,
    planWidth: size.width,
    planHeight: size.height,
  };
}

function moveWalkway(at: DragStart, walkwayId: string): PlanDrag | null {
  const walkway = at.walkways.find((a) => a.id === walkwayId);
  if (!walkway) return null;
  return {
    type: 'move-walkway',
    walkwayId,
    startX: at.plan.x,
    startY: at.plan.y,
    originX: walkway.originXInches,
    originY: walkway.originYInches,
  };
}

function resizeWalkway(at: DragStart, walkwayId: string): PlanDrag | null {
  const walkway = at.walkways.find((a) => a.id === walkwayId);
  if (!walkway) return null;
  return {
    type: 'resize-walkway',
    walkwayId,
    startX: at.plan.x,
    startY: at.plan.y,
    length: walkway.lengthInches,
    width: walkway.widthInches,
  };
}

/** The plan as a bed or walkway drag sees it. */
export interface DragPlan {
  /** Beds as saved, before this drag. */
  beds: LayoutBedDto[];
  /** Walkways as saved, before this drag. */
  walkways: LayoutWalkwayDto[];
  /** The plot the shapes must stay inside. */
  plot: PlanFrame;
  canEdit: boolean;
  allowBedGeometry: boolean;
}

/** Where a dragged bed or walkway would land, drawn until pointer up saves it. */
export type DragPreview =
  | { kind: 'bed'; bedId: string; geometry: BedGeometryDto }
  | { kind: 'walkway'; walkway: LayoutWalkwayDto };

/**
 * Where the bed or walkway being moved or resized would land with the pointer at
 * `pointer` (plan inches): snapped to the half foot and kept inside the plot.
 *
 * @returns `null` for a drag that moves no bed or walkway, or when the drag may
 *   not change the plan.
 */
export function dragPreview(drag: PlanDrag, pointer: Point, plan: DragPlan): DragPreview | null {
  switch (drag.type) {
    case 'move-walkway':
      return plan.canEdit ? movedWalkway(drag, pointer, plan) : null;
    case 'resize-walkway':
      return resizedWalkway(drag, pointer, plan);
    case 'move-bed':
      return plan.allowBedGeometry && plan.canEdit ? movedBed(drag, pointer, plan) : null;
    case 'resize-bed':
      return resizedBed(drag, pointer, plan);
    default:
      return null;
  }
}

function movedWalkway(
  drag: Extract<PlanDrag, { type: 'move-walkway' }>,
  pointer: Point,
  plan: DragPlan,
): DragPreview | null {
  const walkway = plan.walkways.find((a) => a.id === drag.walkwayId);
  if (!walkway) return null;
  const origin = snappedOrigin(drag, pointer, plan.plot, {
    width: walkway.lengthInches,
    height: walkway.widthInches,
  });
  return { kind: 'walkway', walkway: { ...walkway, ...origin } };
}

function resizedWalkway(
  drag: Extract<PlanDrag, { type: 'resize-walkway' }>,
  pointer: Point,
  plan: DragPlan,
): DragPreview | null {
  const walkway = plan.walkways.find((a) => a.id === drag.walkwayId);
  if (!walkway) return null;
  const size = clampSizeToPlot(plan.plot, {
    x: walkway.originXInches,
    y: walkway.originYInches,
    width: drag.length + (pointer.x - drag.startX),
    height: drag.width + (pointer.y - drag.startY),
  });
  return {
    kind: 'walkway',
    walkway: { ...walkway, lengthInches: size.width, widthInches: size.height },
  };
}

function movedBed(
  drag: Extract<PlanDrag, { type: 'move-bed' }>,
  pointer: Point,
  plan: DragPlan,
): DragPreview | null {
  const geometry = plan.beds.find((b) => b.id === drag.bedId)?.geometry;
  if (!geometry) return null;
  const origin = snappedOrigin(drag, pointer, plan.plot, bedPlanSize(geometry));
  return { kind: 'bed', bedId: drag.bedId, geometry: { ...geometry, ...origin } };
}

function resizedBed(
  drag: Extract<PlanDrag, { type: 'resize-bed' }>,
  pointer: Point,
  plan: DragPlan,
): DragPreview | null {
  const geometry = plan.beds.find((b) => b.id === drag.bedId)?.geometry;
  if (!geometry) return null;
  // A turned bed's length runs down the plan, so the pointer's x sizes its width.
  const turned = geometry.orientation === 90 || geometry.orientation === 270;
  const size = clampSizeToPlot(plan.plot, {
    x: geometry.originXInches,
    y: geometry.originYInches,
    width: drag.planWidth + (pointer.x - drag.startX),
    height: drag.planHeight + (pointer.y - drag.startY),
  });
  return {
    kind: 'bed',
    bedId: drag.bedId,
    geometry: {
      ...geometry,
      lengthInches: turned ? size.height : size.width,
      widthInches: turned ? size.width : size.height,
    },
  };
}

/** The grabbed point stays under the pointer, snapped and kept inside the plot. */
function snappedOrigin(
  drag: { startX: number; startY: number; originX: number; originY: number },
  pointer: Point,
  plot: PlanFrame,
  size: { width: number; height: number },
): { originXInches: number; originYInches: number } {
  const next = originFromGrabOffset({
    origin: { x: drag.originX, y: drag.originY },
    grabbedAt: { x: drag.startX, y: drag.startY },
    pointer,
  });
  return clampOriginToPlot(plot, {
    x: snapHalfFoot(next.originXInches),
    y: snapHalfFoot(next.originYInches),
    width: size.width,
    height: size.height,
  });
}

import type { LayoutWalkwayDto, LayoutBedDto, LayoutPlantingDto } from '@hedgerow/shared-types';
import { plantingFootprintRadius } from './footprint';
import { localToPlan, bedPlanSize } from './rotate';

export type PlanHit =
  | { kind: 'planting'; plantingId: string }
  | { kind: 'walkway-handle'; walkwayId: string }
  | { kind: 'walkway'; walkwayId: string }
  | { kind: 'bed-handle'; bedId: string }
  | { kind: 'bed'; bedId: string }
  | { kind: 'empty' };

export type PlanGesture =
  'pan' | 'move-planting' | 'move-walkway' | 'resize-walkway' | 'move-bed' | 'resize-bed';

/**
 * What dragging from a point on the plan does: pans on empty ground, moves what
 * was hit, or resizes from a handle.
 */
export function classifyGesture(hit: PlanHit): PlanGesture {
  switch (hit.kind) {
    case 'empty':
      return 'pan';
    case 'planting':
      return 'move-planting';
    case 'walkway':
      return 'move-walkway';
    case 'walkway-handle':
      return 'resize-walkway';
    case 'bed':
      return 'move-bed';
    case 'bed-handle':
      return 'resize-bed';
  }
}

/** Pointerup with movement below this (plan inches) is a click, not a drag. */
export const CLICK_INCH_THRESHOLD = 4;

/**
 * Whether a pointer that moved from start to end clicked rather than dragged:
 * it moved less than `threshold`. Every argument is in plan inches.
 */
export function isClickNotDrag(
  start: { x: number; y: number },
  end: { x: number; y: number },
  threshold = CLICK_INCH_THRESHOLD,
): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) < threshold;
}

/** What a plan hit-test looks at, and where. */
export interface PlanHitQuery {
  beds: LayoutBedDto[];
  plantings: LayoutPlantingDto[];
  walkways?: LayoutWalkwayDto[];
  /** The point, in plan inches. */
  point: { x: number; y: number };
  /** How far from a corner a resize handle reaches, in plan inches. */
  handleInches: number;
  /** False on Overview, where planting marks are drawn but not dragged. */
  includePlantings?: boolean;
}

/**
 * Hit-test in plan inches.
 * Order: planting, walkway handle, walkway body, bed handle, bed body, empty.
 * Later beds/walkways/plantings win when overlapping (drawn on top).
 */
export function hitTestPlan(query: PlanHitQuery): PlanHit {
  const { includePlantings = true } = query;
  return (
    (includePlantings ? plantingAt(query) : null) ??
    walkwayAt(query) ??
    bedAt(query) ?? { kind: 'empty' }
  );
}

function plantingAt({ beds, plantings, point }: PlanHitQuery): PlanHit | null {
  for (const planting of [...plantings].reverse()) {
    const place = planting.placement;
    const geometry = place && beds.find((b) => b.id === place.bedId)?.geometry;
    if (!place || !geometry) continue;
    const center = localToPlan(geometry, place.xInches, place.yInches);
    const r = plantingFootprintRadius(planting.spacingInches);
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    if (dx * dx + dy * dy <= r * r) {
      return { kind: 'planting', plantingId: planting.id };
    }
  }
  return null;
}

function walkwayAt({ walkways = [], point, handleInches }: PlanHitQuery): PlanHit | null {
  const drawn = [...walkways].reverse();
  const handle = drawn.find((walkway) =>
    inHandle(point.x, point.y, walkwayBox(walkway), handleInches),
  );
  if (handle) return { kind: 'walkway-handle', walkwayId: handle.id };
  const body = drawn.find((walkway) => inBox(point.x, point.y, walkwayBox(walkway)));
  return body ? { kind: 'walkway', walkwayId: body.id } : null;
}

function bedAt({ beds, point, handleInches }: PlanHitQuery): PlanHit | null {
  const drawn = [...beds]
    .reverse()
    .flatMap((bed) => (bed.geometry ? [{ bed, box: bedBox(bed.geometry) }] : []));
  const handle = drawn.find(({ box }) => inHandle(point.x, point.y, box, handleInches));
  if (handle) return { kind: 'bed-handle', bedId: handle.bed.id };
  const body = drawn.find(({ box }) => inBox(point.x, point.y, box));
  return body ? { kind: 'bed', bedId: body.bed.id } : null;
}

function bedBox(geo: NonNullable<LayoutBedDto['geometry']>): {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
} {
  const size = bedPlanSize(geo);
  return {
    x0: geo.originXInches,
    y0: geo.originYInches,
    x1: geo.originXInches + size.width,
    y1: geo.originYInches + size.height,
  };
}

function walkwayBox(walkway: LayoutWalkwayDto): { x0: number; y0: number; x1: number; y1: number } {
  return {
    x0: walkway.originXInches,
    y0: walkway.originYInches,
    x1: walkway.originXInches + walkway.lengthInches,
    y1: walkway.originYInches + walkway.widthInches,
  };
}

function inBox(
  x: number,
  y: number,
  box: { x0: number; y0: number; x1: number; y1: number },
): boolean {
  return x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
}

function inHandle(
  x: number,
  y: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  handleInches: number,
): boolean {
  return x >= box.x1 - handleInches && x <= box.x1 && y >= box.y1 - handleInches && y <= box.y1;
}

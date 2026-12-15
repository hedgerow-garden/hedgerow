import type { LayoutFlagDto } from '@hedgerow/shared-types';
import { centerDistance, pairRequiredSpacing, placementFits } from './spacing';

export type EvaluateBed = {
  id: string;
  geometry: {
    lengthInches: number;
    widthInches: number;
  } | null;
};

export type EvaluatePlanting = {
  id: string;
  spacingInches: number | null;
  placement: { bedId: string; xInches: number; yInches: number } | null;
};

/** The layout as last saved, evaluated with today's catalog spacing. */
export type SavedLayout = { beds: EvaluateBed[]; plantings: EvaluatePlanting[] };

/**
 * Spacing and fit problems. A catalog update can widen a plant's spacing
 * after it was placed. With `saved`, a problem the saved layout already had
 * does not block, as long as none of its plantings moved and their bed kept
 * its size: it is flagged "closer than recommended" instead. New placements
 * follow the current values.
 */
export function evaluateLayout(
  beds: EvaluateBed[],
  plantings: EvaluatePlanting[],
  saved?: SavedLayout,
): LayoutFlagDto[] {
  const flags = layoutProblems(beds, plantings);
  if (!saved) return flags;
  const before = new Set(layoutProblems(saved.beds, saved.plantings).map(flagKey));
  const savedPlantings = new Map(saved.plantings.map((p) => [p.id, p]));
  const savedBeds = new Map(saved.beds.map((b) => [b.id, b]));
  const bedById = new Map(beds.map((b) => [b.id, b]));
  const unchanged = (plantingId: string) => {
    const now = plantings.find((p) => p.id === plantingId)?.placement;
    const then = savedPlantings.get(plantingId)?.placement;
    if (!now || !then) return false;
    if (now.bedId !== then.bedId || now.xInches !== then.xInches || now.yInches !== then.yInches) {
      return false;
    }
    const bed = bedById.get(now.bedId)?.geometry;
    const savedBed = savedBeds.get(now.bedId)?.geometry;
    return (
      bed?.lengthInches === savedBed?.lengthInches && bed?.widthInches === savedBed?.widthInches
    );
  };
  return flags.map((flag) =>
    flag.blocking && before.has(flagKey(flag)) && flag.plantingIds.every(unchanged)
      ? { ...flag, blocking: false, message: GRANDFATHERED[flag.kind] }
      : flag,
  );
}

const GRANDFATHERED: Partial<Record<LayoutFlagDto['kind'], string>> = {
  spacing: 'Closer than recommended',
  fit: 'Closer to the bed edge than recommended',
};

function flagKey(flag: LayoutFlagDto): string {
  return `${flag.kind}:${[...flag.plantingIds].sort().join(',')}`;
}

/** A planting on the plan, with where it is. */
type Placed = { planting: EvaluatePlanting; placement: NonNullable<EvaluatePlanting['placement']> };

function layoutProblems(beds: EvaluateBed[], plantings: EvaluatePlanting[]): LayoutFlagDto[] {
  const placed = plantings.flatMap((planting): Placed[] =>
    planting.placement ? [{ planting, placement: planting.placement }] : [],
  );
  return [...fitProblems(beds, placed), ...spacingProblems(placed)];
}

/** Plantings with no spacing to check, or outside their bed or too near its edge. */
function fitProblems(beds: EvaluateBed[], placed: Placed[]): LayoutFlagDto[] {
  const bedById = new Map(beds.map((b) => [b.id, b]));
  return placed.flatMap(({ planting, placement }): LayoutFlagDto[] => {
    if (planting.spacingInches === null) {
      return [{ kind: 'unavailable', plantingIds: [planting.id], blocking: false }];
    }
    const geometry = bedById.get(placement.bedId)?.geometry;
    const fits =
      geometry &&
      placementFits(
        placement.xInches,
        placement.yInches,
        geometry.lengthInches,
        geometry.widthInches,
        planting.spacingInches,
      );
    return fits ? [] : [{ kind: 'fit', plantingIds: [planting.id], blocking: true }];
  });
}

/** Pairs in one bed closer than either needs. */
function spacingProblems(placed: Placed[]): LayoutFlagDto[] {
  const byBed = new Map<string, Placed[]>();
  for (const p of placed) {
    const list = byBed.get(p.placement.bedId);
    if (list) list.push(p);
    else byBed.set(p.placement.bedId, [p]);
  }
  return [...byBed.values()].flatMap((group) =>
    group.flatMap((a, i) => group.slice(i + 1).flatMap((b) => tooClose(a, b))),
  );
}

/** A spacing flag for two plantings closer than either needs, or none. */
function tooClose(a: Placed, b: Placed): LayoutFlagDto[] {
  const required = pairRequiredSpacing(a.planting.spacingInches, b.planting.spacingInches);
  if (required === null) return [];
  const dist = centerDistance(
    a.placement.xInches,
    a.placement.yInches,
    b.placement.xInches,
    b.placement.yInches,
  );
  return dist < required
    ? [{ kind: 'spacing', plantingIds: [a.planting.id, b.planting.id], blocking: true }]
    : [];
}

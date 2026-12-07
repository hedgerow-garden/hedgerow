import type { LayoutBedDto, LayoutPlantingDto } from '@hedgerow/shared-types';
import { evaluateLayout } from './evaluate-layout';
import { planToLocal } from './plan-coords';
import { bedPlanSize } from './rotate';

export type CatalogDropOutcome = 'ok' | 'miss' | 'spacing' | 'fit';

const PROBE_ID = 'catalog-drop-probe';

/**
 * What happens when a plant dragged from the catalog panel is dropped on the
 * open bed.
 *
 * @param planX - The drop point, in plan inches.
 * @param planY - The drop point, in plan inches.
 * @param spacingInches - The plant's spacing, in inches.
 * @returns `'miss'` outside the bed (or when it has no shape), `'fit'` too
 *   close to the bed's edge, `'spacing'` too close to another plant, else
 *   `'ok'`.
 */
export function catalogDropOutcome(
  openBed: LayoutBedDto,
  existing: LayoutPlantingDto[],
  planX: number,
  planY: number,
  spacingInches: number,
): CatalogDropOutcome {
  const geo = openBed.geometry;
  if (!geo) return 'miss';
  const size = bedPlanSize(geo);
  if (
    planX < geo.originXInches ||
    planX > geo.originXInches + size.width ||
    planY < geo.originYInches ||
    planY > geo.originYInches + size.height
  ) {
    return 'miss';
  }
  const local = planToLocal(geo, planX, planY);
  const flags = evaluateLayout(
    [
      {
        id: openBed.id,
        geometry: { lengthInches: geo.lengthInches, widthInches: geo.widthInches },
      },
    ],
    [
      ...existing.map((p) => ({
        id: p.id,
        spacingInches: p.spacingInches,
        placement: p.placement,
      })),
      {
        id: PROBE_ID,
        spacingInches,
        placement: { bedId: openBed.id, xInches: local.x, yInches: local.y },
      },
    ],
  );
  const blocking = flags.filter((f) => f.blocking && f.plantingIds.includes(PROBE_ID));
  if (blocking.some((f) => f.kind === 'fit')) return 'fit';
  if (blocking.some((f) => f.kind === 'spacing')) return 'spacing';
  return 'ok';
}

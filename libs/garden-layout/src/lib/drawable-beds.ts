import type { LayoutBedDto } from '@hedgerow/shared-types';

/**
 * The beds that can be drawn on the plan: those with a shape. A bed without one
 * is listed but not drawn.
 */
export function drawableBeds(beds: LayoutBedDto[]): LayoutBedDto[] {
  return beds.filter((bed) => bed.geometry !== null);
}

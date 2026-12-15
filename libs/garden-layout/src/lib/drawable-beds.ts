import type { LayoutBedDto } from '@hedgerow/shared-types';

/** A bed with a shape, so it can be drawn. */
export type DrawableBed = LayoutBedDto & { geometry: NonNullable<LayoutBedDto['geometry']> };

/**
 * The beds that can be drawn on the plan: those with a shape. A bed without one
 * is listed but not drawn.
 */
export function drawableBeds(beds: LayoutBedDto[]): DrawableBed[] {
  return beds.filter((bed): bed is DrawableBed => bed.geometry !== null);
}

import { localToPlan, type RotatableBed } from './rotate';

/**
 * A plan point in a bed's own inches: the inverse of {@link localToPlan},
 * rounded to whole inches.
 *
 * @param planX - In plan inches.
 * @param planY - In plan inches.
 */
export function planToLocal(
  bed: RotatableBed,
  planX: number,
  planY: number,
): { x: number; y: number } {
  const {
    originXInches: ox,
    originYInches: oy,
    lengthInches: L,
    widthInches: W,
    orientation,
  } = bed;
  let x: number;
  let y: number;
  switch (orientation) {
    case 0:
      x = planX - ox;
      y = planY - oy;
      break;
    case 90:
      x = oy + L - planY;
      y = planX - ox;
      break;
    case 180:
      x = ox + L - planX;
      y = oy + W - planY;
      break;
    case 270:
      x = planY - oy;
      y = ox + W - planX;
      break;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * A point in a bed's own inches after going to plan inches and back. Rounding
 * can move it by an inch, which a placement must survive.
 */
export function roundTripLocal(
  bed: RotatableBed,
  localX: number,
  localY: number,
): { x: number; y: number } {
  const plan = localToPlan(bed, localX, localY);
  return planToLocal(bed, plan.x, plan.y);
}

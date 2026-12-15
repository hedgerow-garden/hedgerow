/** Origin so the rectangle center sits at the mapped plan point (Create / first-place). */
export function originFromCenter(
  centerX: number,
  centerY: number,
  length: number,
  width: number,
): { originXInches: number; originYInches: number } {
  return {
    originXInches: Math.round(centerX - length / 2),
    originYInches: Math.round(centerY - width / 2),
  };
}

type PlanPoint = { x: number; y: number };

/**
 * Origin so the grabbed plan point stays under the pointer (move, no
 * center-snap). Every point is in plan inches.
 */
export function originFromGrabOffset(move: {
  /** Where the shape's origin was when the drag began. */
  origin: PlanPoint;
  /** Where the pointer grabbed it. */
  grabbedAt: PlanPoint;
  /** Where the pointer is now. */
  pointer: PlanPoint;
}): { originXInches: number; originYInches: number } {
  const { origin, grabbedAt, pointer } = move;
  return {
    originXInches: Math.round(origin.x + (pointer.x - grabbedAt.x)),
    originYInches: Math.round(origin.y + (pointer.y - grabbedAt.y)),
  };
}

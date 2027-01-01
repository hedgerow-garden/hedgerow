/**
 * How far apart two plants must be: the larger of their spacings.
 *
 * @param a - A spacing, in inches.
 * @param b - A spacing, in inches.
 * @returns Inches; `null` when either has none, which never conflicts.
 */
export function pairRequiredSpacing(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  return Math.max(a, b);
}

/**
 * How far a plant's center must stay from a bed's edge: half its spacing,
 * rounded up.
 */
export function fitClearance(spacingInches: number): number {
  return Math.ceil(spacingInches / 2);
}

/** The straight-line distance between two points, in their units. */
export function centerDistance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** How many more of this spacing fit on a grid, given plants already in the bed. */
export function remainingGridCount(
  lengthInches: number,
  widthInches: number,
  spacingInches: number,
  occupied: { xInches: number; yInches: number; spacingInches: number | null }[],
): number {
  const clearance = fitClearance(spacingInches);
  if (lengthInches < spacingInches || widthInches < spacingInches) return 0;
  let count = 0;
  for (let y = clearance; y <= widthInches - clearance; y += spacingInches) {
    for (let x = clearance; x <= lengthInches - clearance; x += spacingInches) {
      const open = occupied.every((plant) => {
        const need = pairRequiredSpacing(spacingInches, plant.spacingInches);
        if (need === null) return true;
        return centerDistance(x, y, plant.xInches, plant.yInches) >= need;
      });
      if (open) count += 1;
    }
  }
  return count;
}

/** Whether a plant needing this spacing fits anywhere in a bed of this size. */
export function fitsInBed(
  lengthInches: number,
  widthInches: number,
  spacingInches: number | null,
): boolean {
  return spacingInches === null || (lengthInches >= spacingInches && widthInches >= spacingInches);
}

/**
 * Whether a plant at a point in a bed keeps half its spacing from every edge.
 * Every argument is in the bed's own inches.
 *
 * @param at - The plant's point in the bed.
 * @param bed - The bed's size.
 * @param spacingInches - `null` always fits.
 */
export function placementFits(
  { xInches, yInches }: { xInches: number; yInches: number },
  { lengthInches, widthInches }: { lengthInches: number; widthInches: number },
  spacingInches: number | null,
): boolean {
  if (spacingInches === null) return true;
  if (!fitsInBed(lengthInches, widthInches, spacingInches)) return false;
  const c = fitClearance(spacingInches);
  return xInches >= c && xInches <= lengthInches - c && yInches >= c && yInches <= widthInches - c;
}

/**
 * Half the size of a planting's mark on the plan.
 *
 * @param spacingInches - The plant's spacing, in inches.
 * @returns Inches: half the spacing, rounded up; 6 when the spacing is
 *   `null`, for drawing only.
 */
export function plantingFootprintRadius(spacingInches: number | null): number {
  if (spacingInches === null) return 6;
  return Math.ceil(spacingInches / 2);
}

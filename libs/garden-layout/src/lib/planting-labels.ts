/** A bold character's width at the label's largest font size, in plan inches. */
const CHAR_W = 3.1;
/** The mark label's largest font size, in plan inches (`.layout-plant-label`). */
const MARK_FONT_SIZE = 4.6;
/** A bold character's width as a share of its font size. */
const CHAR_EM = CHAR_W / MARK_FONT_SIZE;
/** The share of a mark's width its label may fill, so it clears the edge. */
const MARK_FILL = 0.85;

/**
 * A planting's whole common name, with a font size that fits it across its
 * mark. The plan scales with the zoom, so a name too small to read at first
 * is read by zooming in; it is never cut short (#296).
 *
 * @param radiusInches - The mark's radius, in plan inches.
 * @returns The name, and its font size in plan inches: at most the label's
 *   usual size, smaller for a long name or a small mark.
 */
export function plantingMarkLabel(
  commonName: string,
  radiusInches: number,
): { text: string; fontSize: number } {
  const fits = (2 * radiusInches * MARK_FILL) / (Math.max(commonName.length, 1) * CHAR_EM);
  return { text: commonName, fontSize: Math.min(MARK_FONT_SIZE, fits) };
}

export type PlantingMark = {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
};

export type PlantingMarkLabel = {
  id: string;
  name: string;
  x: number;
  y: number;
};

const CHAR_W = 3.1;
const LABEL_H = 7;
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

/** Place names under each mark and nudge later labels down when boxes overlap. */
export function layoutPlantingLabels(marks: PlantingMark[]): PlantingMarkLabel[] {
  const placed: Array<PlantingMarkLabel & { w: number }> = [];
  const sorted = [...marks].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const mark of sorted) {
    const w = Math.max(16, mark.name.length * CHAR_W);
    let x = mark.x;
    let y = mark.y + mark.r + 6;
    let guard = 0;
    while (guard++ < 24 && placed.some((p) => boxesOverlap(x, y, w, p))) {
      y += LABEL_H + 1;
      x = mark.x + (guard % 2 === 0 ? 8 : -8);
    }
    placed.push({ id: mark.id, name: mark.name, x, y, w });
  }
  return placed.map(({ id, name, x, y }) => ({ id, name, x, y }));
}

function boxesOverlap(
  x: number,
  y: number,
  w: number,
  other: { x: number; y: number; w: number },
): boolean {
  const a1 = x - w / 2;
  const a2 = x + w / 2;
  const b1 = other.x - other.w / 2;
  const b2 = other.x + other.w / 2;
  return a1 < b2 && a2 > b1 && Math.abs(y - other.y) < LABEL_H;
}

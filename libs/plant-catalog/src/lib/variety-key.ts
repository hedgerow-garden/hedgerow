/** Part of a variety key: trimmed, lower case, with runs of spaces as one. */
export function normalizePart(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * The key a catalog variety is merged and upserted by: species and cultivar,
 * normalized, as "species|cultivar" (empty cultivar for the crop itself).
 */
export function buildVarietyKey(species: string, cultivar: string | null | undefined): string {
  return `${normalizePart(species)}|${normalizePart(cultivar ?? '')}`;
}

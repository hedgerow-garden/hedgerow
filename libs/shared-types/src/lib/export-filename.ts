/**
 * A download's file name from a property's name, what it holds, and the day:
 * `back-garden-harvests-2026-12-15.csv`. Only lowercase letters, digits, and
 * dashes come from the name, so nothing a household types reaches the
 * Content-Disposition header.
 *
 * @param what - What the file holds, such as `harvests` or `backup`.
 * @param on - The day it was made, in UTC.
 */
export function exportFilename(propertyName: string, what: string, on: Date, ext: string): string {
  const stem = propertyName
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-');
  return `${stem || 'property'}-${what}-${on.toISOString().slice(0, 10)}.${ext}`;
}

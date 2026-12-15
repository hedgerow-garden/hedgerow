import { describe, expect, it } from 'vitest';
import { exportFilename } from './export-filename';

const day = new Date('2026-12-15T23:30:00Z');

describe('exportFilename', () => {
  it('keeps letters and digits of the name, accents dropped, joined by dashes', () => {
    expect(exportFilename('  Back Garden & Allotment №2 ', 'backup', day, 'json')).toBe(
      'back-garden-allotment-no2-backup-2026-12-15.json',
    );
    expect(exportFilename('Uñé', 'harvests', day, 'csv')).toBe('une-harvests-2026-12-15.csv');
  });

  it('falls back to "property" for a name with nothing to keep', () => {
    expect(exportFilename('🌱 / 🌳', 'plantings', day, 'csv')).toBe(
      'property-plantings-2026-12-15.csv',
    );
  });
});

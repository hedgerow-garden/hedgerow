// The backup service's own rules: who may back up, which files it takes, and
// the name a restore gets. Mapping a file to rows and back is the repository's,
// tested against a real database in plant-catalog-data.
import { describe, expect, it } from 'vitest';
import type { PropertyBackupDto } from '@hedgerow/shared-types';
import type { PropertyArchive } from './ports';
import { PropertyBackupService } from './property-backup';

/** The smallest valid backup: a property with nothing in it. */
function emptyBackup(name = 'Back garden'): PropertyBackupDto {
  return {
    format: 'hedgerow-property-backup',
    version: 1,
    exportedAt: '2026-12-01T09:00:00.000Z',
    property: {
      name,
      notes: null,
      hardinessZone: 7,
      lastFrost: null,
      firstFrost: null,
      lateLastFrost: null,
      earlyFirstFrost: null,
      monthlyMeanC: null,
      lengthInches: 240,
      widthInches: 120,
      place: null,
    },
    seasons: [],
    areas: [],
    trays: [],
    beds: [],
    shapes: [],
    plantings: [],
    harvests: [],
    careEvents: [],
    scoutEvents: [],
    ignoredPests: [],
    soilTests: [],
    pests: [],
    pestSightings: [],
    companionPairs: [],
  };
}

/** Memory standing in for the repository: restored files can be backed up again. */
function setup(opts: { owned?: string[]; restoreFails?: Error; leftOut?: string[] } = {}) {
  const owned = new Set(opts.owned ?? []);
  const stored = new Map<string, PropertyBackupDto>();
  const restored: Array<{ ownerId: string; name: string }> = [];
  const archive: PropertyArchive = {
    backupOf: async (gardenId) => {
      const file = stored.get(gardenId);
      if (!file) return null;
      const { format: _f, version: _v, exportedAt: _e, ...content } = file;
      return content;
    },
    restore: async ({ ownerId, name, backup }) => {
      if (opts.restoreFails) throw opts.restoreFails;
      const gardenId = `g${stored.size + 1}`;
      stored.set(gardenId, { ...backup, property: { ...backup.property, name } });
      restored.push({ ownerId, name });
      return { gardenId, leftOut: opts.leftOut ?? [] };
    },
  };
  const service = new PropertyBackupService(
    { get: async (_gardenId, userId) => (userId === 'u1' ? { role: 'owner' } : null) },
    { findOwnedByNormalizedName: async (_u, name) => (owned.has(name) ? { id: 'x' } : null) },
    archive,
  );
  return { service, restored };
}

describe('PropertyBackupService', () => {
  it('backs up a property as a dated file with the backup header', async () => {
    const { service } = setup();
    const { gardenId } = await service.restore('u1', emptyBackup());
    const now = new Date('2026-12-15T09:00:00.000Z');
    const file = await service.backup('u1', gardenId, now);
    expect(file.filename).toBe('back-garden-backup-2026-12-15.json');
    expect(file.body).toMatchObject({
      format: 'hedgerow-property-backup',
      version: 1,
      exportedAt: '2026-12-15T09:00:00.000Z',
      property: { name: 'Back garden' },
    });
  });

  it('restores as a new property the restorer owns, and reports the plants left out', async () => {
    const { service, restored } = setup({ leftOut: ['Yacon'] });
    expect(await service.restore('u1', emptyBackup())).toEqual({
      gardenId: 'g1',
      name: 'Back garden',
      leftOut: ['Yacon'],
    });
    expect(restored).toEqual([{ ownerId: 'u1', name: 'Back garden' }]);
  });

  it('names a restore "(restored)", then "(restored 2)", beside ones the member owns', async () => {
    const { service } = setup({ owned: ['back garden', 'back garden (restored)'] });
    expect((await service.restore('u1', emptyBackup())).name).toBe('Back garden (restored 2)');
  });

  it('keeps a long name within 120 characters when it adds "(restored)"', async () => {
    const { service } = setup({ owned: ['x'.repeat(120)] });
    const { name } = await service.restore('u1', emptyBackup('x'.repeat(120)));
    expect(name).toHaveLength(120);
    expect(name.endsWith(' (restored)')).toBe(true);
  });

  it('refuses a file that is not a backup', async () => {
    const { service } = setup();
    for (const file of [null, 'text', { format: 'something-else' }]) {
      await expect(service.restore('u1', file)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'This file is not a Hedgerow backup',
      });
    }
  });

  it('names where a damaged backup is wrong', async () => {
    const backup = emptyBackup();
    backup.property.lengthInches = -1;
    const { service, restored } = setup();
    await expect(service.restore('u1', backup)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.stringMatching(/^This backup is damaged: property\.lengthInches /) as unknown,
    });
    expect(restored).toEqual([]);
  });

  it('passes on a failed restore', async () => {
    const down = new Error('connection lost');
    const { service } = setup({ restoreFails: down });
    await expect(service.restore('u1', emptyBackup())).rejects.toBe(down);
  });

  it('hides a property from someone who is not a member', async () => {
    const { service } = setup();
    const { gardenId } = await service.restore('u1', emptyBackup());
    await expect(service.backup('u2', gardenId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.backup('u1', 'no-such-property')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

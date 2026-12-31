// The backup service's own rules: who may back up, which files it takes, and
// the name a restore gets. Mapping a file to rows and back is the repository's,
// tested against a real database in plant-catalog-data.
import { describe, expect, it } from 'vitest';
import type { PropertyBackupDto, PropertyBackupV1Dto } from '@hedgerow/shared-types';
import type { BackupPhoto, PropertyArchive } from './ports';
import { PropertyBackupService } from './property-backup';

/** The smallest valid backup: a property with nothing in it. */
function emptyBackup(name = 'Back garden'): PropertyBackupDto {
  return {
    format: 'hedgerow-property-backup',
    version: 2,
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
  const stored = new Map<string, { backup: PropertyBackupDto; photos: BackupPhoto[] }>();
  const restored: Array<{ ownerId: string; name: string }> = [];
  const archive: PropertyArchive = {
    backupOf: async (gardenId) => {
      const file = stored.get(gardenId);
      if (!file) return null;
      const { format: _f, version: _v, exportedAt: _e, ...content } = file.backup;
      return { content, photos: listed(file.photos) };
    },
    restore: async ({ ownerId, name, backup, photos }) => {
      if (opts.restoreFails) throw opts.restoreFails;
      const gardenId = `g${stored.size + 1}`;
      const kept: BackupPhoto[] = [];
      for await (const photo of photos) kept.push(photo);
      stored.set(gardenId, {
        backup: { ...backup, property: { ...backup.property, name } },
        photos: kept,
      });
      restored.push({ ownerId, name });
      return { gardenId, leftOut: opts.leftOut ?? [] };
    },
  };
  const service = new PropertyBackupService(
    { get: async (_gardenId, userId) => (userId === 'u1' ? { role: 'owner' } : null) },
    { findOwnedByNormalizedName: async (_u, name) => (owned.has(name) ? { id: 'x' } : null) },
    archive,
  );
  return { service, restored, stored };
}

async function* listed(photos: BackupPhoto[]): AsyncGenerator<BackupPhoto> {
  yield* photos;
}

async function collect(photos: AsyncIterable<BackupPhoto>): Promise<BackupPhoto[]> {
  const all: BackupPhoto[] = [];
  for await (const photo of photos) all.push(photo);
  return all;
}

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

describe('PropertyBackupService', () => {
  it('backs up a property as a dated archive with the backup header, and its photos', async () => {
    const { service } = setup();
    const backup = emptyBackup();
    backup.journal = [
      {
        bedId: null,
        plantingId: null,
        writtenOn: '2026-05-01',
        note: 'Mulched.',
        photos: ['photos/journal/0.jpg'],
      },
    ];
    const { gardenId } = await service.restore(
      'u1',
      backup,
      listed([{ name: 'photos/journal/0.jpg', bytes: JPEG }]),
    );
    const now = new Date('2026-12-15T09:00:00.000Z');
    const file = await service.backup('u1', gardenId, now);
    expect(file.filename).toBe('back-garden-backup-2026-12-15.tar');
    expect(file.body).toMatchObject({
      format: 'hedgerow-property-backup',
      version: 2,
      exportedAt: '2026-12-15T09:00:00.000Z',
      property: { name: 'Back garden' },
    });
    expect(await collect(file.photos)).toEqual([{ name: 'photos/journal/0.jpg', bytes: JPEG }]);
  });

  it('restores a version 1 file, its photos inside it, as the archive would give them', async () => {
    const { service, stored } = setup();
    const v1: PropertyBackupV1Dto = { ...emptyBackup(), version: 1 };
    v1.plantings = [
      {
        id: 'p1',
        plant: { varietyKey: 'dataset:kale', name: 'Kale' },
        bedId: null,
        trayId: null,
        plannedOn: null,
        plantedOn: null,
        harvestedOn: null,
        layoutXInches: null,
        layoutYInches: null,
        startMethod: 'direct_seed',
        indoorStartedOn: null,
        seasonYear: 2026,
        life: 'annual',
        note: null,
        photo: 'data:image/gif;base64,R0lGODlh',
        plantedYear: null,
        rootstock: null,
        yearsToFruit: null,
        spacingFeet: null,
        createdAt: '2026-04-01T09:00:00.000Z',
      },
    ];
    v1.plantings[1] = { ...v1.plantings[0]!, id: 'p2', photo: 'data:image/svg+xml,%3Csvg%2F%3E' };
    v1.journal = [
      {
        bedId: null,
        plantingId: null,
        writtenOn: '2026-05-01',
        note: 'Mulched.',
        photos: [base64(JPEG)],
      },
    ];
    await service.restore('u1', v1);
    const { backup, photos } = stored.get('g1')!;
    expect(backup.version).toBe(2);
    expect(backup.plantings.map((x) => x.photo)).toEqual([
      'photos/plantings/0.gif',
      'photos/plantings/1.svg+xml',
    ]);
    expect(backup.journal![0]!.photos).toEqual(['photos/journal/0.jpg']);
    expect(photos.map((p) => [p.name, new TextDecoder().decode(p.bytes)])).toEqual([
      ['photos/plantings/0.gif', 'GIF89a'],
      ['photos/plantings/1.svg+xml', '<svg/>'],
      ['photos/journal/0.jpg', new TextDecoder().decode(JPEG)],
    ]);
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

  it('passes on a version 1 journal photo that does not decode, for the restore to refuse', async () => {
    const { service, stored } = setup();
    const v1: PropertyBackupV1Dto = { ...emptyBackup(), version: 1 };
    // Base64 characters, but one too few to decode.
    v1.journal = [
      { bedId: null, plantingId: null, writtenOn: '2026-05-01', note: 'Mulched.', photos: ['A'] },
    ];
    await service.restore('u1', v1);
    expect(stored.get('g1')!.photos).toEqual([
      { name: 'photos/journal/0.jpg', bytes: new Uint8Array(0) },
    ]);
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

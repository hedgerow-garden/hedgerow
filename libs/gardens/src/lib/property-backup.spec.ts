import { describe, expect, it } from 'vitest';
import type { PropertyBackupRepository, PropertyRestoreRows } from '@hedgerow/plant-catalog-data';
import { sampleBackup } from './backup-fixture';
import { PropertyBackupService } from './property-backup';

type Read = NonNullable<Awaited<ReturnType<PropertyBackupRepository['read']>>>;

const PLANTS = new Map([
  ['dataset:kale', { id: 'kale-id', commonName: 'Kale' }],
  ['dataset:okra', { id: 'okra-id', commonName: 'Okra' }],
]);
const keyOf = (plantId: string) => [...PLANTS].find(([, p]) => p.id === plantId)!;

/**
 * Memory standing in for the database: a restore's rows are read back the way
 * the repository reads them, so a restored property can be backed up again.
 */
function setup(opts: { owned?: string[]; writeFails?: Error } = {}) {
  const written: PropertyRestoreRows[] = [];
  const owned = new Set(opts.owned ?? []);
  const asRead = (rows: PropertyRestoreRows) =>
    ({
      ...rows,
      garden: { ...rows.garden, createdAt: new Date() },
      plantings: rows.plantings.map((planting) => {
        const [varietyKey, plant] = keyOf(planting.plantId);
        return { planting, varietyKey, commonName: plant.commonName, cultivar: null };
      }),
      pairs: rows.companionPairs.map((pair) => ({
        pair,
        plantKey: keyOf(pair.plantId)[0],
        plantName: keyOf(pair.plantId)[1].commonName,
        otherKey: keyOf(pair.otherPlantId)[0],
        otherName: keyOf(pair.otherPlantId)[1].commonName,
      })),
    }) as unknown as Read;
  let n = 0;
  const service = new PropertyBackupService(
    { get: async (gardenId, userId) => (userId === 'u1' ? ({ gardenId, userId } as never) : null) },
    { findOwnedByNormalizedName: async (_u, name) => (owned.has(name) ? ({} as never) : null) },
    {
      read: async (gardenId) => {
        const rows = written.find((r) => r.garden.id === gardenId);
        return rows ? asRead(rows) : null;
      },
      plantIdsByVarietyKey: async (keys) =>
        new Map(keys.flatMap((k) => (PLANTS.has(k) ? [[k, PLANTS.get(k)!.id] as const] : []))),
      write: async (_owner, rows) => {
        if (opts.writeFails) throw opts.writeFails;
        written.push(rows);
      },
    },
    () => `new-${++n}`,
  );
  return { service, written };
}

/** A file with each id replaced by the order it first appears in, to compare two files' shape. */
function sameShape(file: object): unknown {
  const seen = new Map<string, string>();
  const idKey = /^(id|areaId|bedId|trayId|plantingId|pestId)$/;
  return JSON.parse(JSON.stringify(file), (key, value: unknown) => {
    if (!idKey.test(key) || typeof value !== 'string') return value;
    if (!seen.has(value)) seen.set(value, `#${seen.size}`);
    return seen.get(value);
  });
}

describe('PropertyBackupService', () => {
  it('restores a backup that backs up again as the same file, with new ids', async () => {
    const { service } = setup();
    const result = await service.restore('u1', sampleBackup());
    expect(result).toEqual({ gardenId: 'new-1', name: 'Back garden', leftOut: [] });

    const now = new Date('2026-12-15T09:00:00.000Z');
    const again = await service.backup('u1', result.gardenId, now);
    expect(again.filename).toBe('back-garden-backup-2026-12-15.json');
    expect(again.body.areas[0]!.id).not.toBe('a1');
    expect(sameShape(again.body)).toEqual(sameShape(sampleBackup()));
  });

  it('names a restore "(restored)", then "(restored 2)", beside ones the member owns', async () => {
    const { service } = setup({ owned: ['back garden', 'back garden (restored)'] });
    expect((await service.restore('u1', sampleBackup())).name).toBe('Back garden (restored 2)');
  });

  it('keeps a long name within 120 characters when it adds "(restored)"', async () => {
    const backup = sampleBackup();
    backup.property.name = 'x'.repeat(120);
    const { service } = setup({ owned: ['x'.repeat(120)] });
    const { name } = await service.restore('u1', backup);
    expect(name).toHaveLength(120);
    expect(name.endsWith(' (restored)')).toBe(true);
  });

  it('reports the plants the catalog lacks', async () => {
    const backup = sampleBackup();
    backup.plantings[1]!.plant = { varietyKey: 'dataset:yacon', name: 'Yacon' };
    const { service, written } = setup();
    expect((await service.restore('u1', backup)).leftOut).toEqual(['Yacon']);
    expect(written[0]!.plantings).toHaveLength(1);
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
    const backup = sampleBackup() as { harvests: { grams: unknown }[] };
    backup.harvests[0]!.grams = -1;
    const { service } = setup();
    await expect(service.restore('u1', backup)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.stringMatching(/^This backup is damaged: harvests\.0\.grams /) as unknown,
    });
  });

  it('refuses a backup that breaks a rule only the database holds', async () => {
    const { service } = setup({ writeFails: Object.assign(new Error('check'), { code: '23514' }) });
    await expect(service.restore('u1', sampleBackup())).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('passes on any other write failure', async () => {
    const down = new Error('connection lost');
    const { service } = setup({ writeFails: down });
    await expect(service.restore('u1', sampleBackup())).rejects.toBe(down);
  });

  it('hides a property from someone who is not a member', async () => {
    const { service } = setup();
    const { gardenId } = await service.restore('u1', sampleBackup());
    await expect(service.backup('u2', gardenId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.backup('u1', 'no-such-property')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

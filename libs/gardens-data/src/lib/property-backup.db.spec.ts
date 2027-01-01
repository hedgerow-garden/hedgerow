// Repository tests against a real PostgreSQL (PGlite) for a property's backup
// and restore (ADR 0056). Every test makes its own users and properties.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { isIntegrityViolation } from '@hedgerow/database';
import { GardenRepository } from './garden-repository';
import {
  PropertyBackupRepository,
  type BackupPhotos,
  type PropertyRestoreRows,
} from './property-backup-repository';
import type { PropertyBackupDto } from '@hedgerow/shared-types';
import { archived, JOURNAL_PHOTO, JPEG, sampleBackup } from './backup-fixture';
import type { ArchiveFile } from './backup-archive';
import * as schema from '@hedgerow/database';
import {
  createTestDb,
  gardenInput,
  insertPlant,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;
let repo: PropertyBackupRepository;

/** A new property for a test that needs one; its name is never one the owner has. */
async function createOwned(input: Parameters<GardenRepository['createOwned']>[0]) {
  const garden = await new GardenRepository(t.db).createOwned(input);
  if (!garden) throw new Error(`The owner already has a property named ${input.name}`);
  return garden;
}

/** A photo store in memory, as the API's Postgres or S3 store would keep bytes. */
function memoryPhotos(): BackupPhotos & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    put: (gardenId, photoId, bytes) => {
      files.set(`${gardenId}/${photoId}`, bytes);
      return Promise.resolve();
    },
    get: (gardenId, photoId) => Promise.resolve(files.get(`${gardenId}/${photoId}`) ?? null),
  };
}

beforeAll(async () => {
  t = await createTestDb();
  repo = new PropertyBackupRepository(t.db, memoryPhotos());
});
afterAll(() => t.close());
afterEach(() => {
  vi.restoreAllMocks();
});

/** A property with one of every row a backup holds. */
async function fullProperty() {
  const owner = await insertUser(t.db);
  const garden = await createOwned(gardenInput(owner.id));
  const kale = await insertPlant(t.db, 'Kale');
  const bean = await insertPlant(t.db, 'Bean');
  const [area] = await t.db
    .insert(schema.gardenAreas)
    .values({
      gardenId: garden.id,
      name: 'Greenhouse',
      nameNormalized: 'greenhouse',
      kind: 'greenhouse',
    })
    .returning();
  const [tray] = await t.db
    .insert(schema.gardenTrays)
    .values({ gardenId: garden.id, areaId: area!.id, name: 'Tray 1', nameNormalized: 'tray 1' })
    .returning();
  const [bed] = await t.db
    .insert(schema.gardenBeds)
    .values({ gardenId: garden.id, areaId: area!.id, name: 'North', nameNormalized: 'north' })
    .returning();
  await t.db.insert(schema.gardenNonPlantingAreas).values({
    gardenId: garden.id,
    name: 'Shed',
    nameNormalized: 'shed',
    originXInches: 0,
    originYInches: 0,
    lengthInches: 48,
    widthInches: 48,
  });
  await t.db.insert(schema.gardenSeasons).values({ gardenId: garden.id, year: 2026 });
  const [variety] = await t.db
    .insert(schema.gardenVarieties)
    .values({ gardenId: garden.id, plantId: kale.id, name: 'Curly', nameNormalized: 'curly' })
    .returning();
  const [planting] = await t.db
    .insert(schema.gardenPlantings)
    .values({
      gardenId: garden.id,
      plantId: kale.id,
      varietyId: variety!.id,
      bedId: bed!.id,
      plantedOn: '2026-04-01',
    })
    .returning();
  await t.db
    .insert(schema.gardenPlantings)
    .values({ gardenId: garden.id, plantId: bean.id, trayId: tray!.id });
  await t.db
    .insert(schema.gardenPlantingHarvests)
    .values({ plantingId: planting!.id, harvestedOn: '2026-06-01', grams: 300 });
  await t.db.insert(schema.gardenCareEvents).values({
    plantingId: planting!.id,
    kind: 'water',
    occurrenceOn: '2026-05-01',
    action: 'completed',
  });
  await t.db
    .insert(schema.gardenScoutEvents)
    .values({ bedId: bed!.id, occurrenceOn: '2026-05-04', action: 'dismissed' });
  await t.db.insert(schema.gardenIgnoredPests).values({ gardenId: garden.id, pestId: 'aphids' });
  await t.db
    .insert(schema.gardenSoilTests)
    .values({ bedId: bed!.id, testedOn: '2026-03-01', ph: 6.5 });
  const [pest] = await t.db
    .insert(schema.gardenPests)
    .values({ gardenId: garden.id, name: 'Rabbits', crops: ['kale'] })
    .returning();
  await t.db.insert(schema.gardenPestSightings).values({
    gardenId: garden.id,
    bedId: bed!.id,
    plantingId: planting!.id,
    gardenPestId: pest!.id,
    seenOn: '2026-05-10',
    severity: 'few',
  });
  await t.db.insert(schema.companionPairs).values({
    gardenId: garden.id,
    plantId: kale.id,
    otherPlantId: bean.id,
    kind: 'helps',
    reason: 'Beans feed the soil.',
  });
  const [entry] = await t.db
    .insert(schema.gardenJournalEntries)
    .values({ gardenId: garden.id, bedId: bed!.id, writtenOn: '2026-05-11', note: 'Netted.' })
    .returning();
  await t.db
    .insert(schema.gardenJournalPhotos)
    .values({ entryId: entry!.id, gardenId: garden.id, contentType: 'image/jpeg', byteSize: 6 });
  await t.db
    .insert(schema.gardenSeedPackets)
    .values({ gardenId: garden.id, plantId: bean.id, seeds: 80 });
  return { owner, gardenId: garden.id, kale, bean };
}

describe('reading a property for a backup', () => {
  it('reads one of every part, with each plant named by its variety key', async () => {
    const p = await fullProperty();
    const read = (await repo.read(p.gardenId))!;
    expect(read.garden.id).toBe(p.gardenId);
    for (const part of [
      read.seasons,
      read.areas,
      read.trays,
      read.beds,
      read.shapes,
      read.harvests,
      read.careEvents,
      read.scoutEvents,
      read.ignoredPests,
      read.soilTests,
      read.pests,
      read.pestSightings,
      read.pairs,
      read.journalEntries,
      read.journalPhotos,
      read.seedPackets,
      read.varieties,
    ]) {
      expect(part).toHaveLength(1);
    }
    expect(read.plantings.map((x) => x.varietyKey).sort()).toEqual(
      [p.kale.varietyKey, p.bean.varietyKey].sort(),
    );
    expect(read.pairs[0]).toMatchObject({
      plantKey: p.kale.varietyKey,
      plantName: 'Kale',
      otherKey: p.bean.varietyKey,
      otherName: 'Bean',
    });
  });

  it("leaves out another property's rows", async () => {
    await fullProperty();
    const owner = await insertUser(t.db);
    const empty = await createOwned(gardenInput(owner.id));
    const read = (await repo.read(empty.id))!;
    expect([read.plantings, read.harvests, read.soilTests, read.scoutEvents, read.pairs]).toEqual([
      [],
      [],
      [],
      [],
      [],
    ]);
  });

  it('is null for a property that does not exist', async () => {
    expect(await repo.read(randomUUID())).toBeNull();
  });
});

describe('finding plants by variety key', () => {
  it('maps the keys the catalog has and leaves out the rest', async () => {
    const kale = await insertPlant(t.db, 'Kale');
    const found = await repo.plantIdsByVarietyKey([kale.varietyKey, 'dataset:no-such-plant']);
    expect([...found]).toEqual([[kale.varietyKey, kale.id]]);
    expect(await repo.plantIdsByVarietyKey([])).toEqual(new Map());
  });
});

/** A small restored property: a bed in an area, a planting in it, and a harvest. */
function restoreRows(ownerId: string, plantId: string, harvests = 1): PropertyRestoreRows {
  const gardenId = randomUUID();
  const areaId = randomUUID();
  const bedId = randomUUID();
  const plantingId = randomUUID();
  return {
    garden: { ...gardenInput(ownerId, `Restored ${gardenId}`), id: gardenId },
    seasons: [],
    areas: [{ id: areaId, gardenId, name: 'Veg', nameNormalized: 'veg', kind: 'vegetable' }],
    trays: [],
    beds: [{ id: bedId, gardenId, areaId, name: 'North', nameNormalized: 'north' }],
    shapes: [],
    plantings: [{ id: plantingId, gardenId, plantId, bedId }],
    harvests: Array.from({ length: harvests }, () => ({
      plantingId,
      harvestedOn: '2026-06-01',
    })),
    careEvents: [],
    scoutEvents: [],
    ignoredPests: [],
    soilTests: [],
    pests: [],
    pestSightings: [],
    companionPairs: [],
    journalEntries: [],
    seedPackets: [],
    varieties: [],
  };
}

describe('writing a restored property', () => {
  it('writes the property, its owner, and its rows', async () => {
    const owner = await insertUser(t.db);
    const plant = await insertPlant(t.db);
    const rows = restoreRows(owner.id, plant.id);
    await repo.write(owner.id, rows);
    const membership = await t.db.query.gardenMemberships.findFirst({
      where: eq(schema.gardenMemberships.gardenId, rows.garden.id),
    });
    expect(membership).toMatchObject({ userId: owner.id, role: 'owner' });
    const read = (await repo.read(rows.garden.id))!;
    expect(read.plantings[0]!.planting.bedId).toBe(rows.beds[0]!.id);
    expect(read.harvests).toHaveLength(1);
  });

  it('writes nothing, and says so, when the owner made a property by its name since (#585)', async () => {
    const owner = await insertUser(t.db);
    const plant = await insertPlant(t.db);
    const rows = restoreRows(owner.id, plant.id);
    await createOwned(gardenInput(owner.id, rows.garden.name));
    expect(await repo.write(owner.id, rows)).toBe(false);
    expect(await repo.read(rows.garden.id)).toBeNull();
  });

  it('answers a restore that lost its name to another with a conflict, not a damaged file', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    await createOwned(gardenInput(owner.id, 'Taken plot'));
    await expect(
      repo.restore({ ownerId: owner.id, name: 'Taken plot', backup, photos: samplePhotos() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('writes nothing when one row breaks a rule', async () => {
    const owner = await insertUser(t.db);
    const plant = await insertPlant(t.db);
    // Two harvests of one planting on one day break a unique index.
    const rows = restoreRows(owner.id, plant.id, 2);
    const err: unknown = await repo.write(owner.id, rows).catch((e: unknown) => e);
    expect(isIntegrityViolation(err)).toBe(true);
    expect(await repo.read(rows.garden.id)).toBeNull();
  });
});

describe('integrity violations', () => {
  it('knows a broken rule from any other error, bare or wrapped', () => {
    expect(isIntegrityViolation({ code: '23514' })).toBe(true);
    expect(isIntegrityViolation({ cause: { code: '23503' } })).toBe(true);
    expect(isIntegrityViolation({ code: '42P01' })).toBe(false);
    expect(isIntegrityViolation(new Error('down'))).toBe(false);
    expect(isIntegrityViolation(null)).toBe(false);
  });
});

let sequence = 0;
/** Increasing UUIDs, so rows that tie on every other column read back in the order written. */
const orderedId = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;

/** The sample backup, its plants this test's own (their variety keys are unique per test). */
async function sampleWithOwnPlants() {
  const kale = await insertPlant(t.db, 'Kale');
  const okra = await insertPlant(t.db, 'Okra');
  const json = JSON.stringify(sampleBackup())
    .replaceAll('"dataset:kale"', JSON.stringify(kale.varietyKey))
    .replaceAll('"dataset:okra"', JSON.stringify(okra.varietyKey));
  return { backup: JSON.parse(json) as PropertyBackupDto, kale, okra };
}

/** A file with each id replaced by the order it first appears in, to compare two files' shape. */
function sameShape(file: object): unknown {
  const seen = new Map<string, string>();
  const idKey = /^(id|areaId|bedId|trayId|plantingId|pestId|varietyId)$/;
  return JSON.parse(JSON.stringify(file), (key, value: unknown) => {
    if (!idKey.test(key) || typeof value !== 'string') return value;
    if (!seen.has(value)) seen.set(value, `#${seen.size}`);
    return seen.get(value);
  });
}

/** A property's backup, its photos read as an archive would read them. */
async function backedUp(archive: PropertyBackupRepository, gardenId: string) {
  const found = (await archive.backupOf(gardenId))!;
  const files: ArchiveFile[] = [];
  for await (const file of found.photos) files.push(file);
  return { content: found.content, files };
}

/** The sample's journal photo, as its archive holds it. */
const samplePhotos = () => archived({ [JOURNAL_PHOTO]: JPEG });

/** The first bytes of a GIF: a planting photo may be any image the browser read. */
const GIF = new TextEncoder().encode('GIF89a');

describe('restoring a backup and backing it up again', () => {
  it('backs up a restored property as the same file and photos, with new ids', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    const archive = new PropertyBackupRepository(t.db, memoryPhotos(), orderedId);
    const restored = await archive.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: samplePhotos(),
    });
    expect(restored.leftOut).toEqual([]);

    const again = await backedUp(archive, restored.gardenId);
    const { format: _f, version: _v, exportedAt: _e, ...content } = backup;
    expect(again.content.areas[0]!.id).not.toBe(backup.areas[0]!.id);
    expect(sameShape(again.content)).toEqual(sameShape(content));
    expect(again.files).toEqual([{ name: JOURNAL_PHOTO, bytes: JPEG }]);
  });

  it('keeps a planting photo of any image type, and backs it up as the same file', async () => {
    const owner = await insertUser(t.db);
    const { backup, kale: kalePlant } = await sampleWithOwnPlants();
    backup.plantings[0]!.photo = 'photos/plantings/0.gif';
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: archived({ 'photos/plantings/0.gif': GIF }),
    });
    const [kale] = await t.db
      .select({ photo: schema.gardenPlantings.photo })
      .from(schema.gardenPlantings)
      .where(eq(schema.gardenPlantings.plantId, kalePlant.id));
    expect(kale!.photo).toBe(`data:image/gif;base64,${Buffer.from(GIF).toString('base64')}`);
    const again = await backedUp(repo, restored.gardenId);
    // The sample's two plantings share a creation time, so either may come first.
    expect(again.content.plantings.map((x) => x.photo).filter(Boolean)).toEqual([
      'photos/plantings/0.gif',
    ]);
    expect(again.files).toEqual([{ name: 'photos/plantings/0.gif', bytes: GIF }]);
  });

  it('leaves out a plant the catalog lacks, and names it', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    backup.plantings[1]!.plant = { varietyKey: 'dataset:no-such-plant', name: 'Yacon' };
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: archived({}),
    });
    expect(restored.leftOut).toEqual(['Yacon']);
    expect((await repo.backupOf(restored.gardenId))!.content.plantings).toHaveLength(1);
  });

  it('leaves out a seed packet of a plant the catalog lacks', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    backup.seedPackets![0]!.plant = { varietyKey: 'dataset:no-such-plant', name: 'Yacon' };
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: archived({}),
    });
    expect(restored.leftOut).toEqual(['Yacon']);
    expect((await repo.backupOf(restored.gardenId))!.content.seedPackets).toEqual([]);
  });

  it('restores a file made before seed packets', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    delete backup.seedPackets;
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: archived({}),
    });
    expect((await repo.backupOf(restored.gardenId))!.content.seedPackets).toEqual([]);
  });

  it('restores a file made before varieties', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    delete backup.varieties;
    for (const x of backup.plantings) delete x.varietyId;
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: samplePhotos(),
    });
    const again = (await repo.backupOf(restored.gardenId))!.content;
    expect(again.varieties).toEqual([]);
    expect(again.plantings.map((x) => x.varietyId)).toEqual([null, null]);
  });

  it('leaves out a variety of a plant the catalog lacks, with its plantings', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    const yacon = { varietyKey: 'dataset:no-such-plant', name: 'Yacon' };
    backup.varieties![0]!.plant = yacon;
    backup.plantings[0]!.plant = yacon;
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: samplePhotos(),
    });
    expect(restored.leftOut).toEqual(['Yacon']);
    const again = (await repo.backupOf(restored.gardenId))!.content;
    expect([again.varieties, again.plantings.length]).toEqual([[], 1]);
  });

  it('refuses a planting that names a variety of another plant, or one it lacks', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    backup.plantings[1]!.varietyId = 'v1';
    await expect(
      repo.restore({ ownerId: owner.id, name: 'Back garden', backup, photos: archived({}) }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'This backup is damaged: a planting names a variety of another plant',
    });
    backup.plantings[1]!.varietyId = 'v9';
    await expect(
      repo.restore({ ownerId: owner.id, name: 'Back garden', backup, photos: archived({}) }),
    ).rejects.toMatchObject({
      message: 'This backup is damaged: a planting names a variety it does not have',
    });
  });

  it('refuses a backup that breaks a rule only the database holds, writing nothing', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    // Two beds by one name break a unique index the file's schema cannot see.
    backup.beds.push({ ...backup.beds[0]!, id: 'b-twin' });
    const name = `Twin beds ${randomUUID()}`;
    await expect(
      repo.restore({ ownerId: owner.id, name, backup, photos: archived({}) }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message:
        'This backup is damaged: it breaks a rule of a property, such as two beds by one name',
    });
    const garden = await t.db.query.gardens.findFirst({ where: eq(schema.gardens.name, name) });
    expect(garden).toBeUndefined();
  });

  it('passes on any other failure', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    const down = new Error('connection lost');
    const archive = new PropertyBackupRepository(t.db, memoryPhotos());
    vi.spyOn(archive, 'write').mockRejectedValue(down);
    await expect(
      archive.restore({ ownerId: owner.id, name: 'Back garden', backup, photos: archived({}) }),
    ).rejects.toBe(down);
  });

  it('is null for a property that does not exist', async () => {
    expect(await repo.backupOf(randomUUID())).toBeNull();
  });

  it('puts each journal photo in the photo store under the new property', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    const photos = memoryPhotos();
    const restored = await new PropertyBackupRepository(t.db, photos).restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup,
      photos: samplePhotos(),
    });
    const [photo] = await t.db
      .select()
      .from(schema.gardenJournalPhotos)
      .where(eq(schema.gardenJournalPhotos.gardenId, restored.gardenId));
    expect(photo).toMatchObject({ contentType: 'image/jpeg', byteSize: JPEG.byteLength });
    expect(photos.files.get(`${restored.gardenId}/${photo!.id}`)).toEqual(JPEG);
  });

  it('names a photo the store has lost, and leaves it out of the archive and the restore', async () => {
    const p = await fullProperty();
    const backup = await backedUp(repo, p.gardenId);
    expect(backup.content.journal).toEqual([
      expect.objectContaining({ note: 'Netted.', photos: [JOURNAL_PHOTO] }),
    ]);
    expect(backup.files).toEqual([]);

    const owner = await insertUser(t.db);
    const { backup: sample } = await sampleWithOwnPlants();
    const restored = await repo.restore({
      ownerId: owner.id,
      name: 'Back garden',
      backup: sample,
      photos: archived({}),
    });
    const rows = await t.db
      .select()
      .from(schema.gardenJournalPhotos)
      .where(eq(schema.gardenJournalPhotos.gardenId, restored.gardenId));
    expect(rows).toEqual([]);
  });

  it.each([
    ['a photo it does not name', { 'photos/journal/9.jpg': JPEG }, 'a photo it does not name'],
    ['a journal photo that is not an image', { [JOURNAL_PHOTO]: GIF }, 'not a JPEG, PNG, or WebP'],
    [
      'a planting photo past the size a planting keeps',
      { 'photos/plantings/0.jpg': new Uint8Array(300_001) },
      'planting photo is too large',
    ],
  ])('refuses %s, keeping nothing', async (_what, files, message) => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    backup.plantings[0]!.photo = 'photos/plantings/0.jpg';
    const name = `Damaged ${randomUUID()}`;
    await expect(
      repo.restore({ ownerId: owner.id, name, backup, photos: archived(files) }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.stringContaining(message),
    });
    expect(await t.db.query.gardens.findFirst({ where: eq(schema.gardens.name, name) })).toBe(
      undefined,
    );
  });

  it('keeps nothing when the photo store fails, and queues what it kept for deletion', async () => {
    const owner = await insertUser(t.db);
    const { backup } = await sampleWithOwnPlants();
    const tried: string[] = [];
    const failing: BackupPhotos = {
      put: (_gardenId, photoId) => {
        tried.push(photoId);
        return Promise.reject(new Error('bucket hedgerow-photos unreachable'));
      },
      get: () => Promise.resolve(null),
    };
    const name = `Photos down ${randomUUID()}`;
    await expect(
      new PropertyBackupRepository(t.db, failing).restore({
        ownerId: owner.id,
        name,
        backup,
        photos: samplePhotos(),
      }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(await t.db.query.gardens.findFirst({ where: eq(schema.gardens.name, name) })).toBe(
      undefined,
    );
    const queued = await t.db
      .select()
      .from(schema.journalPhotoDeletions)
      .where(eq(schema.journalPhotoDeletions.photoId, tried[0]!));
    expect(queued).toHaveLength(1);
  });
});

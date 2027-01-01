// Repository tests against a real PostgreSQL (PGlite) for the journal and its
// photos (ADR 0063). Every test makes its own users and properties.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gardenBeds, gardenPlantings, gardens, users } from '@hedgerow/database';
import {
  createTestDb,
  insertBed,
  insertPlant,
  insertPlanting,
  insertProperty,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';
import { JournalRepository } from './journal-repository';
import { PostgresPhotoStore } from './postgres-photo-store';

let t: TestDb;
let repo: JournalRepository;
let photos: PostgresPhotoStore;

beforeAll(async () => {
  t = await createTestDb();
  repo = new JournalRepository(t.db);
  photos = new PostgresPhotoStore(t.db);
});
afterAll(() => t.close());

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);

/** A property with a bed holding a planting of Kale 'Red Russian', and its owner. */
async function property() {
  const owner = await insertUser(t.db);
  const garden = await insertProperty(t.db, owner.id);
  const bed = await insertBed(t.db, garden.id, { name: 'North' });
  const plant = await insertPlant(t.db, 'Kale');
  const planting = await insertPlanting(t.db, {
    gardenId: garden.id,
    plantId: plant.id,
    bedId: bed.id,
  });
  const write = async (
    writtenOn: string,
    extra: Partial<Parameters<JournalRepository['insertEntry']>[0]> = {},
  ) => {
    const id = await repo.insertEntry({
      gardenId: garden.id,
      bedId: null,
      plantingId: null,
      writtenOn,
      note: `Note of ${writtenOn}`,
      authorId: owner.id,
      ...extra,
    });
    if (!id) throw new Error('Not written');
    return id;
  };
  return { owner, garden, bed, planting, write };
}

const photoOf = (gardenId: string, entryId: string) =>
  repo.insertPhoto({ entryId, gardenId, contentType: 'image/jpeg', byteSize: JPEG.byteLength });

describe('JournalRepository', () => {
  it('lists entries newest day first, each with its bed, planting, author, and photos', async () => {
    const p = await property();
    const older = await p.write('2026-04-01');
    const newer = await p.write('2026-05-01', { bedId: p.bed.id, plantingId: p.planting.id });
    const photo = await photoOf(p.garden.id, newer);
    const { entries } = await repo.listEntries(p.garden.id, {}, 200);
    expect(entries.map((e) => e.id)).toEqual([newer, older]);
    expect(entries[0]).toMatchObject({
      bedName: 'North',
      plantingName: 'Kale',
      author: p.owner.displayName,
      photos: [{ id: photo, contentType: 'image/jpeg' }],
    });
    expect(entries[1]).toMatchObject({ bedName: null, plantingName: null, photos: [] });
  });

  it('writes an entry under the id given once; a second write with it writes nothing', async () => {
    const p = await property();
    const id = randomUUID();
    expect(await p.write('2026-05-01', { id })).toBe(id);
    await expect(p.write('2026-05-02', { id })).rejects.toThrow('Not written');
    const { entries } = await repo.listEntries(p.garden.id, {}, 200);
    expect(entries.map((e) => [e.id, e.writtenOn])).toEqual([[id, '2026-05-01']]);
  });

  it('pages by whole days: at least the page size, to the end of the last day', async () => {
    const p = await property();
    const june3 = await p.write('2026-06-03');
    const june2a = await p.write('2026-06-02');
    const june2b = await p.write('2026-06-02');
    const june1 = await p.write('2026-06-01');
    const first = await repo.listEntries(p.garden.id, {}, 2);
    expect(first.entries.map((e) => e.id).sort()).toEqual([june3, june2a, june2b].sort());
    expect(first.olderBefore).toBe('2026-06-02');
    const next = await repo.listEntries(p.garden.id, { before: first.olderBefore! }, 2);
    expect(next).toMatchObject({ entries: [{ id: june1 }], olderBefore: null });
    const exact = await repo.listEntries(p.garden.id, { before: '2026-06-03' }, 3);
    expect(exact.olderBefore).toBeNull();
  });

  it('narrows to a bed or a planting, and keeps to its own property', async () => {
    const p = await property();
    const other = await property();
    const onBed = await p.write('2026-05-01', { bedId: p.bed.id });
    const onPlanting = await p.write('2026-05-02', { bedId: p.bed.id, plantingId: p.planting.id });
    await p.write('2026-05-03');
    await other.write('2026-05-04');
    expect(
      (await repo.listEntries(p.garden.id, { bedId: p.bed.id }, 200)).entries.map((e) => e.id),
    ).toEqual([onPlanting, onBed]);
    expect(
      (await repo.listEntries(p.garden.id, { plantingId: p.planting.id }, 200)).entries.map(
        (e) => e.id,
      ),
    ).toEqual([onPlanting]);
    expect(await repo.getEntry(other.garden.id, onBed)).toBeNull();
    expect(await repo.getPhoto(other.garden.id, await photoOf(p.garden.id, onBed))).toBeNull();
  });

  it('changes an entry', async () => {
    const p = await property();
    const id = await p.write('2026-05-01');
    await repo.updateEntry(p.garden.id, id, { note: 'Watered.', bedId: p.bed.id });
    expect(await repo.getEntry(p.garden.id, id)).toMatchObject({
      note: 'Watered.',
      bedId: p.bed.id,
    });
  });

  it('keeps an entry when its bed, planting, or author goes, about none of them', async () => {
    const p = await property();
    const author = await insertUser(t.db);
    const id = await p.write('2026-05-01', {
      bedId: p.bed.id,
      plantingId: p.planting.id,
      authorId: author.id,
    });
    await t.db.delete(gardenPlantings).where(eq(gardenPlantings.id, p.planting.id));
    await t.db.delete(gardenBeds).where(eq(gardenBeds.id, p.bed.id));
    await t.db.delete(users).where(eq(users.id, author.id));
    expect(await repo.getEntry(p.garden.id, id)).toMatchObject({
      bedId: null,
      plantingId: null,
      author: null,
    });
  });

  it('refuses an empty note', async () => {
    const p = await property();
    await expect(p.write('2026-05-01', { note: '' })).rejects.toThrow();
  });
});

describe('deleted photos (the outbox)', () => {
  it('queues a photo deleted alone, with its entry, or with its property, until cleared', async () => {
    const p = await property();
    const entry = await p.write('2026-05-01');
    const alone = await photoOf(p.garden.id, entry);
    const withEntry = await photoOf(p.garden.id, entry);
    const other = await property();
    const withProperty = await photoOf(other.garden.id, await other.write('2026-05-01'));

    await repo.deletePhoto(p.garden.id, alone);
    await repo.deleteEntry(p.garden.id, entry);
    await t.db.delete(gardens).where(eq(gardens.id, other.garden.id));

    const pending = await repo.pendingDeletions(10_000);
    expect(pending).toEqual(
      expect.arrayContaining([
        { photoId: alone, gardenId: p.garden.id },
        { photoId: withEntry, gardenId: p.garden.id },
        { photoId: withProperty, gardenId: other.garden.id },
      ]),
    );
    await repo.clearDeletions([alone, withEntry, withProperty]);
    const left = (await repo.pendingDeletions(10_000)).map((x) => x.photoId);
    expect(left).not.toContain(alone);
    expect(left).not.toContain(withProperty);
    await expect(repo.clearDeletions([])).resolves.toBeUndefined();
  });

  it('gives at most as many as asked for', async () => {
    const p = await property();
    const entry = await p.write('2026-05-01');
    await photoOf(p.garden.id, entry);
    await photoOf(p.garden.id, entry);
    await repo.deleteEntry(p.garden.id, entry);
    expect(await repo.pendingDeletions(1)).toHaveLength(1);
  });
});

describe('PostgresPhotoStore', () => {
  it('keeps, replaces, and serves a photo’s bytes, which go with its row', async () => {
    const p = await property();
    const entry = await p.write('2026-05-01');
    const id = await photoOf(p.garden.id, entry);
    await photos.put(p.garden.id, id, new Uint8Array([1]));
    await photos.put(p.garden.id, id, JPEG);
    expect(await photos.get(p.garden.id, id)).toEqual(JPEG);
    await repo.deletePhoto(p.garden.id, id);
    expect(await photos.get(p.garden.id, id)).toBeNull();
  });

  it('removes bytes left behind, and nothing when given nothing', async () => {
    const p = await property();
    const id = await photoOf(p.garden.id, await p.write('2026-05-01'));
    await photos.put(p.garden.id, id, JPEG);
    await photos.remove([{ gardenId: p.garden.id, photoId: id }]);
    expect(await photos.get(p.garden.id, id)).toBeNull();
    await expect(photos.remove([])).resolves.toBeUndefined();
  });
});

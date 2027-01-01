// The sweeper against a real PostgreSQL (PGlite): photos deleted in the
// database have their bytes deleted from the store, and a failing store
// keeps them queued (ADR 0063).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { createTestDb, insertProperty, insertUser, type TestDb } from '@hedgerow/database/testing';
import { JournalRepository } from '@hedgerow/journal-data';
import { PhotoSweeper } from './photo-sweeper';
import type { RemovablePhotoStore } from './photo-store.provider';

let t: TestDb;
let repo: JournalRepository;

beforeAll(async () => {
  t = await createTestDb();
  repo = new JournalRepository(t.db);
});
afterAll(() => t.close());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** `count` photos on one entry, deleted with it, so their bytes wait in the outbox. */
async function deletedPhotos(count: number): Promise<string[]> {
  const owner = await insertUser(t.db);
  const garden = await insertProperty(t.db, owner.id);
  const entryId = await repo.insertEntry({
    gardenId: garden.id,
    bedId: null,
    plantingId: null,
    writtenOn: '2026-05-01',
    note: 'Pruned.',
    authorId: owner.id,
  });
  if (!entryId) throw new Error('Not written');
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(
      await repo.insertPhoto({
        entryId,
        gardenId: garden.id,
        contentType: 'image/jpeg',
        byteSize: 1,
      }),
    );
  }
  await repo.deleteEntry(garden.id, entryId);
  return ids;
}

function store(remove: RemovablePhotoStore['remove']): RemovablePhotoStore {
  return { put: vi.fn(), get: vi.fn(), remove };
}

describe('PhotoSweeper', () => {
  it('deletes the bytes of every deleted photo, in batches, then forgets them', async () => {
    const ids = await deletedPhotos(201);
    const removed: string[] = [];
    const sweeper = new PhotoSweeper(
      { db: t.db },
      store(async (photos) => {
        removed.push(...photos.map((p) => p.photoId));
      }),
    );
    await sweeper.sweep();
    expect(removed).toEqual(expect.arrayContaining(ids));
    const left = (await repo.pendingDeletions(10_000)).map((p) => p.photoId);
    expect(left.filter((id) => ids.includes(id))).toEqual([]);
  });

  it('keeps them queued, and says so, when the store fails', async () => {
    const ids = await deletedPhotos(1);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const sweeper = new PhotoSweeper(
      { db: t.db },
      store(() => Promise.reject(new Error('bucket unreachable'))),
    );
    await expect(sweeper.sweep()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('photos.sweep_failed bucket unreachable');
    expect((await repo.pendingDeletions(10_000)).map((p) => p.photoId)).toEqual(
      expect.arrayContaining(ids),
    );
  });

  it('runs one sweep at a time, at boot and every ten minutes until stopped', async () => {
    const sweeper = new PhotoSweeper(
      { db: t.db },
      store(async () => undefined),
    );
    const first = sweeper.sweep();
    expect(sweeper.sweep()).toBe(first);
    await first;
    vi.useFakeTimers();
    const sweep = vi.spyOn(sweeper, 'sweep').mockResolvedValue(undefined);
    sweeper.onApplicationBootstrap();
    expect(sweep).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(sweep).toHaveBeenCalledTimes(2);
    sweeper.onModuleDestroy();
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(sweep).toHaveBeenCalledTimes(2);
  });
});

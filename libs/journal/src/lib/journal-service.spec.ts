import { describe, expect, it } from 'vitest';
import type { GardenRole, JournalEntryDto, PestSightingDto } from '@hedgerow/shared-types';
import { JournalService, type JournalStore, type PhotoStore } from './journal-service';

const TODAY = '2026-05-10';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);

/** Property g1 with bed b1 holding planting p1, planting p2 in no bed, and bed b2. */
function setup(role: GardenRole | null = 'collaborator', photoStore?: Partial<PhotoStore>) {
  const entries = new Map<string, JournalEntryDto>();
  const files = new Map<string, Uint8Array>();
  let next = 0;
  /** What the store says the next page starts before. */
  let older: string | null = null;
  const store: JournalStore = {
    listEntries: async (gardenId, filter) => ({
      entries: [...entries.values()].filter(
        (e) =>
          gardenId === 'g1' &&
          (!filter.bedId || e.bedId === filter.bedId) &&
          (!filter.plantingId || e.plantingId === filter.plantingId),
      ),
      olderBefore: older,
    }),
    getEntry: async (gardenId, id) => (gardenId === 'g1' ? (entries.get(id) ?? null) : null),
    insertEntry: async (input) => {
      const id = input.id ?? `e${++next}`;
      if (entries.has(id)) return null;
      entries.set(id, {
        id,
        writtenOn: input.writtenOn,
        note: input.note,
        bedId: input.bedId,
        bedName: null,
        plantingId: input.plantingId,
        plantingName: null,
        author: input.authorId,
        photos: [],
      });
      return id;
    },
    updateEntry: async (_gardenId, id, patch) => {
      entries.set(id, { ...entries.get(id)!, ...patch });
    },
    deleteEntry: async (_gardenId, id) => {
      entries.delete(id);
    },
    insertPhoto: async (input) => {
      const id = `ph${++next}`;
      entries.get(input.entryId)!.photos.push({ id, contentType: input.contentType });
      return id;
    },
    getPhoto: async (gardenId, photoId) => {
      if (gardenId !== 'g1') return null;
      for (const e of entries.values()) {
        const photo = e.photos.find((p) => p.id === photoId);
        if (photo) return photo;
      }
      return null;
    },
    deletePhoto: async (_gardenId, photoId) => {
      for (const e of entries.values()) e.photos = e.photos.filter((p) => p.id !== photoId);
    },
  };
  const sightings = [
    { id: 's1', bedId: 'b1', plantingId: 'p1', seenOn: '2026-05-04' },
    { id: 's2', bedId: 'b1', plantingId: null, seenOn: '2026-05-02' },
  ] as PestSightingDto[];
  const service = new JournalService({
    memberships: { get: async (gardenId) => (gardenId === 'g1' && role ? { role } : null) },
    store,
    places: {
      bedInGarden: async (gardenId, bedId) => gardenId === 'g1' && ['b1', 'b2'].includes(bedId),
      plantingBed: async (_gardenId, plantingId) =>
        (({ p1: 'b1', p2: null }) as Record<string, string | null>)[plantingId],
    },
    sightings: {
      listSightings: async (_gardenId, bedId) =>
        sightings.filter((s) => !bedId || s.bedId === bedId),
    },
    photos: {
      put: async (gardenId, photoId, bytes) => {
        files.set(`${gardenId}/${photoId}`, bytes);
      },
      get: async (gardenId, photoId) => files.get(`${gardenId}/${photoId}`) ?? null,
      ...photoStore,
    },
  });
  return {
    service,
    store,
    entries,
    files,
    pageStartsBefore: (day: string | null) => {
      older = day;
    },
  };
}

const note = (extra: object = {}) => ({ writtenOn: TODAY, note: 'Mulched.', ...extra });

describe('JournalService (#305)', () => {
  it('writes a note on the property, and lists it with the sightings and the member role', async () => {
    const { service } = setup();
    const entry = await service.write('g1', 'u1', note(), TODAY);
    expect(entry).toMatchObject({ bedId: null, plantingId: null, author: 'u1' });
    const journal = await service.list('g1', 'u1');
    expect(journal.myRole).toBe('collaborator');
    expect(journal.entries.map((e) => e.id)).toEqual([entry.id]);
    expect(journal.sightings.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('keeps a note sent twice with the same id once, and returns it both times', async () => {
    const { service, entries } = setup();
    const first = await service.write('g1', 'u1', note({ id: 'n1' }), TODAY);
    const again = await service.write('g1', 'u1', note({ id: 'n1', note: 'Resent.' }), TODAY);
    expect(again).toEqual(first);
    expect([...entries.keys()]).toEqual(['n1']);
  });

  it("refuses an id another property's entry has", async () => {
    const { service, store } = setup();
    await service.write('g1', 'u1', note({ id: 'n1' }), TODAY);
    // The entry is another property's: this one cannot read it.
    store.getEntry = async () => null;
    await expect(service.write('g1', 'u1', note({ id: 'n1' }), TODAY)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('puts a note on a planting in its bed when no bed is given', async () => {
    const { service } = setup();
    expect(await service.write('g1', 'u1', note({ plantingId: 'p1' }), TODAY)).toMatchObject({
      bedId: 'b1',
      plantingId: 'p1',
    });
    expect(await service.write('g1', 'u1', note({ plantingId: 'p2' }), TODAY)).toMatchObject({
      bedId: null,
    });
  });

  it('narrows the journal and its sightings to one planting', async () => {
    const { service } = setup();
    await service.write('g1', 'u1', note({ plantingId: 'p1' }), TODAY);
    await service.write('g1', 'u1', note({ bedId: 'b1' }), TODAY);
    const journal = await service.list('g1', 'u1', { plantingId: 'p1' });
    expect(journal.entries).toHaveLength(1);
    expect(journal.sightings.map((s) => s.id)).toEqual(['s1']);
  });

  it('gives the sightings of the page’s own days, and where the next page starts', async () => {
    const t = setup();
    t.pageStartsBefore('2026-05-03');
    const first = await t.service.list('g1', 'u1');
    expect(first.olderBefore).toBe('2026-05-03');
    expect(first.sightings.map((s) => s.id)).toEqual(['s1']);
    t.pageStartsBefore(null);
    const older = await t.service.list('g1', 'u1', { before: '2026-05-03' });
    expect(older.sightings.map((s) => s.id)).toEqual(['s2']);
  });

  it('takes a day up to one after today, for a member a time zone ahead', async () => {
    const { service } = setup();
    await expect(
      service.write('g1', 'u1', note({ writtenOn: '2026-05-11' }), TODAY),
    ).resolves.toBeTruthy();
    await expect(
      service.write('g1', 'u1', note({ writtenOn: '2026-05-12' }), TODAY),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'The day cannot be in the future',
    });
  });

  it('refuses a viewer, a non-member, an unknown bed or planting, and a planting in another bed', async () => {
    await expect(setup('viewer').service.write('g1', 'u1', note(), TODAY)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(setup(null).service.list('g1', 'u1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { service, entries } = setup();
    await expect(service.write('g1', 'u1', note({ bedId: 'b9' }), TODAY)).rejects.toMatchObject({
      message: 'Bed not found',
    });
    await expect(
      service.write('g1', 'u1', note({ plantingId: 'p9' }), TODAY),
    ).rejects.toMatchObject({
      message: 'Planting not found',
    });
    await expect(
      service.write('g1', 'u1', note({ bedId: 'b2', plantingId: 'p1' }), TODAY),
    ).rejects.toMatchObject({ message: 'That planting is not in this bed' });
    expect(entries.size).toBe(0);
  });

  it('changes a note, and moves it with a new planting to that planting’s bed', async () => {
    const { service } = setup();
    const entry = await service.write('g1', 'u1', note({ bedId: 'b2' }), TODAY);
    expect(
      await service.change('g1', 'u1', { id: entry.id, patch: { note: 'Watered.' } }, TODAY),
    ).toMatchObject({
      note: 'Watered.',
      bedId: 'b2',
    });
    expect(
      await service.change('g1', 'u1', { id: entry.id, patch: { plantingId: 'p1' } }, TODAY),
    ).toMatchObject({
      bedId: 'b1',
      plantingId: 'p1',
    });
    expect(
      await service.change('g1', 'u1', { id: entry.id, patch: { bedId: null } }, TODAY),
    ).toMatchObject({
      bedId: null,
      plantingId: 'p1',
    });
    await expect(
      service.change('g1', 'u1', { id: entry.id, patch: { writtenOn: '2027-01-01' } }, TODAY),
    ).rejects.toMatchObject({ message: 'The day cannot be in the future' });
    await expect(
      service.change('g1', 'u1', { id: 'e9', patch: { note: 'x' } }, TODAY),
    ).rejects.toMatchObject({
      message: 'Journal entry not found',
    });
  });

  it('deletes an entry, and refuses one that is not there', async () => {
    const { service, entries } = setup();
    const entry = await service.write('g1', 'u1', note(), TODAY);
    await service.remove('g1', 'u1', entry.id);
    expect(entries.size).toBe(0);
    await expect(service.remove('g1', 'u1', entry.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('adds a photo known by its bytes, serves it to a viewer, and deletes it', async () => {
    const { service, files } = setup();
    const entry = await service.write('g1', 'u1', note(), TODAY);
    const withPhoto = await service.addPhoto('g1', 'u1', entry.id, JPEG);
    const photo = withPhoto.photos[0]!;
    expect(photo.contentType).toBe('image/jpeg');
    expect(files.get(`g1/${photo.id}`)).toBe(JPEG);
    expect(await service.photo('g1', 'u1', photo.id)).toEqual({
      bytes: JPEG,
      contentType: 'image/jpeg',
    });
    await service.removePhoto('g1', 'u1', photo.id);
    await expect(service.photo('g1', 'u1', photo.id)).rejects.toMatchObject({
      message: 'Photo not found',
    });
    await expect(service.removePhoto('g1', 'u1', photo.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a file that is not a photo, one too large, and an eleventh', async () => {
    const { service } = setup();
    const entry = await service.write('g1', 'u1', note(), TODAY);
    await expect(
      service.addPhoto('g1', 'u1', entry.id, new TextEncoder().encode('<svg onload=alert(1)>')),
    ).rejects.toMatchObject({ message: 'Choose a JPEG, PNG, or WebP photo' });
    const huge = new Uint8Array(5 * 1024 * 1024 + 1);
    huge.set(JPEG);
    await expect(service.addPhoto('g1', 'u1', entry.id, huge)).rejects.toMatchObject({
      httpStatus: 413,
    });
    for (let i = 0; i < 10; i++) await service.addPhoto('g1', 'u1', entry.id, JPEG);
    await expect(service.addPhoto('g1', 'u1', entry.id, JPEG)).rejects.toMatchObject({
      message: 'An entry can hold at most 10 photos',
    });
    await expect(service.addPhoto('g1', 'u1', 'e9', JPEG)).rejects.toMatchObject({
      message: 'Journal entry not found',
    });
  });

  it('lists no photo whose bytes the store could not keep', async () => {
    const { service, entries } = setup('owner', {
      put: () => Promise.reject(new Error('bucket down')),
    });
    const entry = await service.write('g1', 'u1', note(), TODAY);
    await expect(service.addPhoto('g1', 'u1', entry.id, JPEG)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: 'The photo could not be saved; try again',
    });
    expect(entries.get(entry.id)!.photos).toEqual([]);
  });

  it('answers not found for a photo whose bytes the store has lost', async () => {
    const { service, files } = setup();
    const entry = await service.write('g1', 'u1', note(), TODAY);
    const photo = (await service.addPhoto('g1', 'u1', entry.id, JPEG)).photos[0]!;
    files.clear();
    await expect(service.photo('g1', 'u1', photo.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

// Live HTTP test for the journal (#305, ADR 0063): notes on a property, bed,
// or planting, photos uploaded and served, who may do what, and a backup
// that carries them to a restored property.
import { describe, expect, test } from 'vitest';
import type { JournalDto, JournalEntryDto, RestoreResultDto } from '@hedgerow/shared-types';
import { readArchive } from './backup-archive';
import { fixturePlace } from './fixture-place';
import { liveEnabled, LiveClient, uniqueEmail } from './live-http';

/** The first bytes of a JPEG: all the API reads to know one. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);

function photoForm(bytes: Uint8Array<ArrayBuffer>, type = 'image/jpeg'): FormData {
  const form = new FormData();
  form.append('photo', new Blob([bytes], { type }), 'photo.jpg');
  return form;
}

/** A property with a bed holding a potato, its owner, a viewer, and a stranger. */
async function property() {
  const owner = new LiveClient();
  const viewer = new LiveClient();
  const stranger = new LiveClient();
  await owner.register(uniqueEmail('journal-owner'));
  const viewerUser = await viewer.register(uniqueEmail('journal-viewer'));
  await stranger.register(uniqueEmail('journal-stranger'));
  const garden = (await (
    await owner.post('/api/gardens', {
      data: { place: fixturePlace, name: `Journal plot ${Date.now()}` },
    })
  ).json()) as { id: string };
  const base = `/api/gardens/${garden.id}`;
  await owner.post(`${base}/members`, { data: { email: viewerUser.email, role: 'viewer' } });
  const bed = (await (
    await owner.post(`${base}/beds`, {
      data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
    })
  ).json()) as { id: string };
  const search = (await (await owner.get('/api/plants?q=Potato&pageSize=20')).json()) as {
    items: Array<{ id: string; commonName: string; cultivar: string | null }>;
  };
  const potato = search.items.find((p) => p.commonName === 'Potato' && !p.cultivar)!;
  const plantingId = crypto.randomUUID();
  const planted = await owner.post(`${base}/plantings`, {
    data: { id: plantingId, plantId: potato.id, bedId: bed.id },
  });
  expect(planted.status(), await planted.text()).toBe(201);
  return { owner, viewer, stranger, base, bedId: bed.id, plantingId };
}

describe.skipIf(!liveEnabled)('journal http (#305)', () => {
  const today = new Date().toISOString().slice(0, 10);

  test('owners write notes; members read them, with the pest sightings, newest first', async () => {
    const p = await property();
    const journal = `${p.base}/journal`;
    const note = { writtenOn: today, note: 'Earthed up the potatoes.', plantingId: p.plantingId };
    expect((await p.viewer.post(journal, { data: note })).status()).toBe(403);
    expect((await p.stranger.post(journal, { data: note })).status()).toBe(404);
    const written = await p.owner.post(journal, { data: note });
    expect(written.status(), await written.text()).toBe(201);
    expect(await written.json()).toMatchObject({
      bedId: p.bedId,
      bedName: 'North',
      plantingName: 'Potato',
      photos: [],
    });
    await p.owner.post(journal, { data: { writtenOn: '2026-01-02', note: 'Ordered seed.' } });
    await p.owner.post(`${p.base}/pest-sightings`, {
      data: {
        bedId: p.bedId,
        plantingId: p.plantingId,
        pest: { source: 'catalog', id: 'colorado-potato-beetle' },
        seenOn: today,
        severity: 'few',
        note: null,
      },
    });

    const read = (await (await p.viewer.get(journal)).json()) as JournalDto;
    expect(read.myRole).toBe('viewer');
    expect(read.entries.map((e) => e.note)).toEqual(['Earthed up the potatoes.', 'Ordered seed.']);
    expect(read.sightings).toHaveLength(1);
    const onPlanting = (await (
      await p.viewer.get(`${journal}?plantingId=${p.plantingId}`)
    ).json()) as JournalDto;
    expect(onPlanting.entries.map((e) => e.note)).toEqual(['Earthed up the potatoes.']);
    expect((await p.stranger.get(journal)).status()).toBe(404);
  });

  test("keeps a note sent twice with the device's id once, and refuses another property's id (#542)", async () => {
    const p = await property();
    const other = await property();
    const note = { id: crypto.randomUUID(), writtenOn: today, note: 'First frost.' };
    const first = await p.owner.post(`${p.base}/journal`, { data: note });
    expect(first.status(), await first.text()).toBe(201);
    const again = await p.owner.post(`${p.base}/journal`, { data: note });
    expect(again.status(), await again.text()).toBe(201);
    expect(await again.json()).toEqual(await first.json());
    const read = (await (await p.owner.get(`${p.base}/journal`)).json()) as JournalDto;
    expect(read.entries.map((e) => e.id)).toEqual([note.id]);
    const taken = await other.owner.post(`${other.base}/journal`, { data: note });
    expect(taken.status(), await taken.text()).toBe(409);
  });

  test('refuses an empty note, a day in the future, and a malformed filter', async () => {
    const p = await property();
    const journal = `${p.base}/journal`;
    const empty = await p.owner.post(journal, { data: { writtenOn: today, note: '   ' } });
    expect(empty.status()).toBe(400);
    expect(await empty.text()).toContain('Write a note');
    const future = await p.owner.post(journal, { data: { writtenOn: '2999-01-01', note: 'x' } });
    expect(future.status()).toBe(400);
    expect(await future.text()).toContain('The day cannot be in the future');
    expect((await p.owner.get(`${journal}?bedId=not-a-bed`)).status()).toBe(400);
    expect((await p.owner.get(`${journal}?before=last-week`)).status()).toBe(400);
  });

  test('lists only what was written before a day, and says when nothing is older', async () => {
    const p = await property();
    const journal = `${p.base}/journal`;
    for (const writtenOn of ['2026-03-01', '2026-03-02']) {
      await p.owner.post(journal, { data: { writtenOn, note: `On ${writtenOn}` } });
    }
    const page = (await (await p.owner.get(`${journal}?before=2026-03-02`)).json()) as {
      entries: JournalEntryDto[];
      olderBefore: string | null;
    };
    expect(page.entries.map((e) => e.writtenOn)).toEqual(['2026-03-01']);
    expect(page.olderBefore).toBeNull();
  });

  test('changes and deletes an entry', async () => {
    const p = await property();
    const journal = `${p.base}/journal`;
    const entry = (await (
      await p.owner.post(journal, { data: { writtenOn: today, note: 'Mulched.' } })
    ).json()) as JournalEntryDto;
    const changed = await p.owner.patch(`${journal}/${entry.id}`, {
      data: { note: 'Mulched with straw.', bedId: p.bedId },
    });
    expect(await changed.json()).toMatchObject({ note: 'Mulched with straw.', bedName: 'North' });
    expect((await p.viewer.delete(`${journal}/${entry.id}`)).status()).toBe(403);
    expect((await p.owner.delete(`${journal}/${entry.id}`)).status()).toBe(204);
    expect((await p.owner.patch(`${journal}/${entry.id}`, { data: { note: 'x' } })).status()).toBe(
      404,
    );
    expect((await p.owner.delete(`${journal}/not-an-id`)).status()).toBe(404);
  });

  test('stores a photo, serves it only to members and never as anything but an image', async () => {
    const p = await property();
    const journal = `${p.base}/journal`;
    const entry = (await (
      await p.owner.post(journal, { data: { writtenOn: today, note: 'First flowers.' } })
    ).json()) as JournalEntryDto;
    const photos = `${journal}/${entry.id}/photos`;

    expect((await p.viewer.postForm(photos, photoForm(JPEG))).status()).toBe(403);
    // Its type comes from its bytes, not from what the upload claims.
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const notPhoto = await p.owner.postForm(photos, photoForm(svg, 'image/jpeg'));
    expect(notPhoto.status()).toBe(400);
    expect(await notPhoto.text()).toContain('Choose a JPEG, PNG, or WebP photo');
    const huge = new Uint8Array(5 * 1024 * 1024 + 1);
    huge.set(JPEG);
    expect((await p.owner.postForm(photos, photoForm(huge))).status()).toBe(413);
    expect((await p.owner.postForm(photos, new FormData())).status()).toBe(400);

    const added = await p.owner.postForm(photos, photoForm(JPEG, 'text/html'));
    expect(added.status(), await added.text()).toBe(201);
    const photo = ((await added.json()) as JournalEntryDto).photos[0]!;
    expect(photo.contentType).toBe('image/jpeg');

    const served = await fetch(`http://localhost:3000${journal}/photos/${photo.id}`);
    expect(served.status).toBe(401);
    const seen = await p.viewer.get(`${journal}/photos/${photo.id}`);
    expect(seen.status()).toBe(200);
    expect(seen.header('content-type')).toBe('image/jpeg');
    expect(seen.header('x-content-type-options')).toBe('nosniff');
    expect(seen.header('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(seen.header('cache-control')).toBe('private, max-age=604800, immutable');
    expect((await p.stranger.get(`${journal}/photos/${photo.id}`)).status()).toBe(404);

    expect((await p.viewer.delete(`${journal}/photos/${photo.id}`)).status()).toBe(403);
    expect((await p.owner.delete(`${journal}/photos/${photo.id}`)).status()).toBe(204);
    expect((await p.viewer.get(`${journal}/photos/${photo.id}`)).status()).toBe(404);
  });

  test('a backup carries notes and photos to the restored property', async () => {
    const p = await property();
    const journal = `${p.base}/journal`;
    const entry = (await (
      await p.owner.post(journal, {
        data: { writtenOn: today, note: 'Lifted the first potatoes.', plantingId: p.plantingId },
      })
    ).json()) as JournalEntryDto;
    await p.owner.postForm(`${journal}/${entry.id}/photos`, photoForm(JPEG));

    const download = (await p.owner.get(`${p.base}/export/backup.tar`)).bytes();
    const { backup, files } = await readArchive(download);
    expect(backup.journal).toEqual([
      expect.objectContaining({
        note: 'Lifted the first potatoes.',
        photos: ['photos/journal/0.jpg'],
      }),
    ]);
    expect(files.get('photos/journal/0.jpg')).toEqual(JPEG);
    const restored = await p.owner.postFile(
      '/api/gardens/restore',
      new Blob([download], { type: 'application/x-tar' }),
    );
    expect(restored.status(), await restored.text()).toBe(201);
    const { gardenId } = (await restored.json()) as RestoreResultDto;
    const again = (await (
      await p.owner.get(`/api/gardens/${gardenId}/journal`)
    ).json()) as JournalDto;
    const [copy] = again.entries;
    expect(copy).toMatchObject({
      note: 'Lifted the first potatoes.',
      bedName: 'North',
      author: null,
    });
    const photo = await p.owner.get(
      `/api/gardens/${gardenId}/journal/photos/${copy!.photos[0]!.id}`,
    );
    expect(photo.status()).toBe(200);
    expect(photo.header('content-length')).toBe(String(JPEG.byteLength));
  });
});

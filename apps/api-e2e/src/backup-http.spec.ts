import { describe, expect, test } from 'vitest';
import type { PropertyBackupDto, RestoreResultDto } from '@hedgerow/shared-types';
import { archiveFile, readArchive } from './backup-archive';
import { fixturePlace } from './fixture-place';
import { API_ORIGIN, liveEnabled, LiveClient, uniqueEmail } from './live-http';

/** A file with each id replaced by the order it first appears in, and the day it was made left out. */
function sameShape(file: PropertyBackupDto): unknown {
  const seen = new Map<string, string>();
  const idKey = /^(id|areaId|bedId|trayId|plantingId|pestId)$/;
  const { exportedAt: _day, property, ...rest } = file;
  const { name: _name, ...place } = property;
  return JSON.parse(JSON.stringify({ place, rest }), (key, value: unknown) => {
    if (!idKey.test(key) || typeof value !== 'string') return value;
    if (!seen.has(value)) seen.set(value, `#${seen.size}`);
    return seen.get(value);
  });
}

describe.skipIf(!liveEnabled)('property backup and restore http (#301)', () => {
  test('a member backs up a property and restores it as a new one of their own', async () => {
    const owner = new LiveClient();
    const viewer = new LiveClient();
    const stranger = new LiveClient();
    await owner.register(uniqueEmail('backup-owner'));
    const viewerUser = await viewer.register(uniqueEmail('backup-viewer'));
    await stranger.register(uniqueEmail('backup-stranger'));
    const garden = (await (
      await owner.post('/api/gardens', { data: { place: fixturePlace, name: 'Backup plot' } })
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
    await owner.post(`${base}/plantings`, {
      data: { id: plantingId, plantId: potato.id, bedId: bed.id, plantedOn: '2026-04-01' },
    });
    // A photo past the old 100 kB body limit, as the planting editor allows.
    const photo = `data:image/jpeg;base64,${'A'.repeat(200_000)}`;
    const edited = await owner.patch(`${base}/plantings/${plantingId}`, { data: { photo } });
    expect(edited.status(), await edited.text()).toBe(200);
    await owner.post(`${base}/plantings/${plantingId}/harvests`, {
      data: { harvestedOn: '2026-07-01', grams: 900 },
    });
    const earwigs = (await (
      await owner.post(`${base}/own-pests`, { data: { name: 'Earwigs', crops: ['potato'] } })
    ).json()) as { id: string };
    await owner.post(`${base}/pest-sightings`, {
      data: {
        bedId: bed.id,
        plantingId,
        pest: { source: 'property', id: earwigs.id },
        seenOn: '2026-06-01',
        severity: 'few',
        note: null,
      },
    });

    // Any member downloads it; no one else learns it exists.
    const download = await viewer.get(`${base}/export/backup.tar`);
    expect(download.status()).toBe(200);
    expect(download.header('content-type')).toBe('application/x-tar');
    expect(download.header('content-disposition')).toMatch(
      /^attachment; filename="backup-plot-backup-\d{4}-\d{2}-\d{2}\.tar"$/,
    );
    expect(download.header('cache-control')).toBe('no-store');
    expect((await stranger.get(`${base}/export/backup.tar`)).status()).toBe(404);
    const { backup: file, files } = await readArchive(download.bytes());
    expect(file).toMatchObject({ format: 'hedgerow-property-backup', version: 2 });
    expect(file.plantings[0]).toMatchObject({
      plant: { name: 'Potato' },
      photo: 'photos/plantings/0.jpg',
    });
    expect(files.get('photos/plantings/0.jpg')).toEqual(
      new Uint8Array(Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64')),
    );
    expect(file.pestSightings[0]).toMatchObject({ pestId: earwigs.id, plantingId });

    // The viewer's copy keeps the name; the owner's own is told apart.
    const archive = new Blob([download.bytes()], { type: 'application/x-tar' });
    const viewerCopy = await viewer.postFile('/api/gardens/restore', archive);
    expect(viewerCopy.status(), await viewerCopy.text()).toBe(201);
    const restored = (await viewerCopy.json()) as RestoreResultDto;
    expect(restored).toMatchObject({ name: 'Backup plot', leftOut: [] });
    const ownerCopy = (await (
      await owner.postFile('/api/gardens/restore', archive)
    ).json()) as RestoreResultDto;
    expect(ownerCopy.name).toBe('Backup plot (restored)');

    // The new property is the viewer's alone, and backs up as the same archive.
    const mine = await viewer.get(`/api/gardens/${restored.gardenId}`);
    expect(mine.status()).toBe(200);
    expect((await owner.get(`/api/gardens/${restored.gardenId}`)).status()).toBe(404);
    const again = await readArchive(
      (await viewer.get(`/api/gardens/${restored.gardenId}/export/backup.tar`)).bytes(),
    );
    expect(again.backup.beds[0]!.id).not.toBe(bed.id);
    expect(sameShape(again.backup)).toEqual(sameShape(file));
    expect(again.files).toEqual(files);

    // A version 1 file, one JSON with its photos inside, still restores.
    const v1 = {
      ...file,
      version: 1,
      plantings: file.plantings.map((x) => ({ ...x, photo: x.photo && photo })),
    };
    const older = await viewer.post('/api/gardens/restore', { data: v1 });
    expect(older.status(), await older.text()).toBe(201);
    const olderId = ((await older.json()) as RestoreResultDto).gardenId;
    const fromOlder = await readArchive(
      (await viewer.get(`/api/gardens/${olderId}/export/backup.tar`)).bytes(),
    );
    expect(fromOlder.files).toEqual(files);
  });

  test('a restore refuses what is not a backup, a damaged one, and a stranger without a session', async () => {
    const member = new LiveClient();
    await member.register(uniqueEmail('restore-refused'));
    const restore = (data: unknown) => member.post('/api/gardens/restore', { data });
    const notBackup = await restore({ name: 'Plot' });
    expect(notBackup.status()).toBe(400);
    expect(await notBackup.json()).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'This file is not a Hedgerow backup' },
    });
    const damaged = await restore({ format: 'hedgerow-property-backup', version: 1 });
    expect(damaged.status()).toBe(400);
    expect(((await damaged.json()) as { error: { message: string } }).error.message).toMatch(
      /^This backup is damaged: /,
    );
    expect((await new LiveClient().post('/api/gardens/restore', { data: {} })).status()).toBe(401);
  });

  test('a restore refuses an archive that is not one, or that was cut short', async () => {
    const member = new LiveClient();
    await member.register(uniqueEmail('restore-archive'));
    const message = async (file: Blob) => {
      const res = await member.postFile('/api/gardens/restore', file);
      expect(res.status(), await res.text()).toBe(400);
      return ((await res.json()) as { error: { message: string } }).error.message;
    };
    const junk = new Blob([new Uint8Array(4096).fill(65)], { type: 'application/x-tar' });
    expect(await message(junk)).toBe('This file is not a Hedgerow backup');
    const whole = await archiveFile({ format: 'hedgerow-property-backup' }, new Map());
    const cut = new Blob([whole.slice(0, 700)], { type: 'application/x-tar' });
    expect(await message(cut)).toMatch(/^This backup is incomplete/);
  });

  test('a body past 1 MB is refused outside a restore', async () => {
    const res = await fetch(`${API_ORIGIN}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'x@example.com', password: 'x'.repeat(1_100_000) }),
    });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'PAYLOAD_TOO_LARGE',
    );
  });
});

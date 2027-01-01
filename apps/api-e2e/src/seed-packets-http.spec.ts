// Live HTTP test for seed packets (#307): who may do what, viability by
// packed-for year, "sow this week" as the calendar has it, and a backup that
// carries the packets to a restored property.
import { describe, expect, test } from 'vitest';
import type { PlantDetailDto, RestoreResultDto, SeedPacketsDto } from '@hedgerow/shared-types';
import { readArchive } from './backup-archive';
import { fixturePlace } from './fixture-place';
import { liveEnabled, LiveClient, uniqueEmail } from './live-http';

/** A property, its owner, a viewer, a stranger, and the catalog's carrot. */
async function property() {
  const owner = new LiveClient();
  const viewer = new LiveClient();
  const stranger = new LiveClient();
  await owner.register(uniqueEmail('seed-owner'));
  const viewerUser = await viewer.register(uniqueEmail('seed-viewer'));
  await stranger.register(uniqueEmail('seed-stranger'));
  const garden = (await (
    await owner.post('/api/gardens', {
      data: { place: fixturePlace, name: `Seed plot ${Date.now()}` },
    })
  ).json()) as { id: string };
  const base = `/api/gardens/${garden.id}`;
  await owner.post(`${base}/members`, { data: { email: viewerUser.email, role: 'viewer' } });
  const search = (await (await owner.get('/api/plants?q=Carrot&pageSize=20')).json()) as {
    items: Array<{ id: string; commonName: string; cultivar: string | null }>;
  };
  const carrot = search.items.find((p) => p.commonName === 'Carrot' && !p.cultivar)!;
  return { owner, viewer, stranger, gardenId: garden.id, base, carrot };
}

describe.skipIf(!liveEnabled)('seed packets http (#307)', () => {
  const year = new Date().getFullYear();

  test('owners keep packets; viewers read them; strangers find nothing', async () => {
    const p = await property();
    const packets = `${p.base}/seed-packets`;
    const body = { plantId: p.carrot.id, packedForYear: year, grams: 2.5, note: 'Swap' };
    expect((await p.viewer.post(packets, { data: body })).status()).toBe(403);
    expect((await p.stranger.get(packets)).status()).toBe(404);
    const added = await p.owner.post(packets, { data: body });
    expect(added.status(), await added.text()).toBe(201);
    const packet = (await added.json()) as SeedPacketsDto['packets'][number];
    expect(packet).toMatchObject({ commonName: 'Carrot', grams: 2.5, seeds: null, note: 'Swap' });

    const seen = (await (await p.viewer.get(packets)).json()) as SeedPacketsDto;
    expect(seen.myRole).toBe('viewer');
    expect(seen.packets.map((x) => x.id)).toEqual([packet.id]);

    const changed = await p.owner.patch(`${packets}/${packet.id}`, {
      data: { grams: null, seeds: 800 },
    });
    expect(changed.status(), await changed.text()).toBe(200);
    expect(await changed.json()).toMatchObject({ grams: null, seeds: 800, note: 'Swap' });
    expect((await p.viewer.delete(`${packets}/${packet.id}`)).status()).toBe(403);
    expect((await p.owner.delete(`${packets}/${packet.id}`)).status()).toBe(204);
    expect((await p.owner.patch(`${packets}/${packet.id}`, { data: { seeds: 1 } })).status()).toBe(
      404,
    );
  });

  test('refuses an unknown plant, a negative amount, and an empty change', async () => {
    const p = await property();
    const packets = `${p.base}/seed-packets`;
    expect((await p.owner.post(packets, { data: { plantId: crypto.randomUUID() } })).status()).toBe(
      404,
    );
    expect(
      (await p.owner.post(packets, { data: { plantId: p.carrot.id, grams: -1 } })).status(),
    ).toBe(400);
    const { id } = (await (
      await p.owner.post(packets, { data: { plantId: p.carrot.id } })
    ).json()) as { id: string };
    expect((await p.owner.patch(`${packets}/${id}`, { data: {} })).status()).toBe(400);
    expect((await p.owner.patch(`${packets}/not-a-uuid`, { data: { seeds: 1 } })).status()).toBe(
      404,
    );
  });

  test('judges viability for the member’s season, and sow this week as the calendar does', async () => {
    const p = await property();
    const packets = `${p.base}/seed-packets`;
    await p.owner.post(packets, { data: { plantId: p.carrot.id, packedForYear: year - 10 } });
    // Seed packed ten years ago is past its best if the catalog says how long
    // carrot seed keeps; without that, the packet cannot say.
    const detail = (await (
      await p.owner.get(`/api/plants/${p.carrot.id}`)
    ).json()) as PlantDetailDto;
    const status = detail.seeding?.viabilityYears ? 'old' : 'unknown';
    // Each month's middle: whether the catalog's "can sow now" has carrot then.
    const days = Array.from(
      { length: 12 },
      (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-15`,
    );
    const calendarSays: boolean[] = [];
    const packetsSay: boolean[] = [];
    for (const asOf of days) {
      const catalog = (await (
        await p.owner.get(`/api/plants?q=Carrot&pageSize=50&sowNowFor=${p.gardenId}&asOf=${asOf}`)
      ).json()) as { items: Array<{ id: string }> };
      calendarSays.push(catalog.items.some((x) => x.id === p.carrot.id));
      const list = (await (await p.owner.get(`${packets}?asOf=${asOf}`)).json()) as SeedPacketsDto;
      packetsSay.push(list.packets[0]!.sowThisWeek);
      expect(list.packets[0]!.viability.status).toBe(status);
    }
    expect(packetsSay).toEqual(calendarSays);
    // Carrot is sown somewhere in the year, and not in every month of it.
    expect(packetsSay).toContain(true);
    expect(packetsSay).toContain(false);
  });

  test('a backup carries packets to the restored property', async () => {
    const p = await property();
    await p.owner.post(`${p.base}/seed-packets`, {
      data: { plantId: p.carrot.id, packedForYear: year, seeds: 1500, note: 'Nantes, saved' },
    });
    const download = (await p.owner.get(`${p.base}/export/backup.tar`)).bytes();
    const { backup } = await readArchive(download);
    expect(backup.seedPackets).toEqual([
      expect.objectContaining({ packedForYear: year, seeds: 1500, note: 'Nantes, saved' }),
    ]);
    const restored = await p.owner.postFile(
      '/api/gardens/restore',
      new Blob([download], { type: 'application/x-tar' }),
    );
    expect(restored.status(), await restored.text()).toBe(201);
    const { gardenId } = (await restored.json()) as RestoreResultDto;
    const again = (await (
      await p.owner.get(`/api/gardens/${gardenId}/seed-packets`)
    ).json()) as SeedPacketsDto;
    expect(again.packets).toEqual([
      expect.objectContaining({ commonName: 'Carrot', seeds: 1500, note: 'Nantes, saved' }),
    ]);
  });
});

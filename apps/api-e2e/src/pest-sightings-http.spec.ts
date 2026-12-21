// Live HTTP test for pest sightings and a property's own pests (ADR 0051):
// the lookup, recording, the property's own pests, and who may do what.
import { describe, expect, test } from 'vitest';
import { fixturePlace } from './fixture-place';
import { liveEnabled, LiveClient, uniqueEmail } from './live-http';

describe.skipIf(!liveEnabled)('pest sightings http', () => {
  type LookupItem = { id: string; source: string; name: string; attacksBed: boolean };
  type Sighting = {
    id: string;
    pest: { source: string; id: string; name: string };
    severity: string;
    note: string | null;
    recordedBy: string | null;
  };

  test('records catalog and household pests on a bed, with owners writing and viewers reading', async () => {
    const owner = new LiveClient();
    const viewer = new LiveClient();
    const stranger = new LiveClient();
    await owner.register(uniqueEmail('sight-owner'));
    const viewerUser = await viewer.register(uniqueEmail('sight-viewer'));
    await stranger.register(uniqueEmail('sight-stranger'));
    const garden = (await (
      await owner.post('/api/gardens', {
        data: { place: fixturePlace, name: `Sighting plot ${Date.now()}` },
      })
    ).json()) as { id: string };
    await owner.post(`/api/gardens/${garden.id}/members`, {
      data: { email: viewerUser.email, role: 'viewer' },
    });
    const bed = (await (
      await owner.post(`/api/gardens/${garden.id}/beds`, {
        data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
      })
    ).json()) as { id: string };
    const search = (await (await owner.get('/api/plants?q=Potato&pageSize=20')).json()) as {
      items: Array<{ id: string; commonName: string; cultivar: string | null }>;
    };
    const potato = search.items.find((p) => p.commonName === 'Potato' && !p.cultivar)!;
    const plantingId = crypto.randomUUID();
    expect(
      (
        await owner.post(`/api/gardens/${garden.id}/plantings`, {
          data: { id: plantingId, plantId: potato.id, bedId: bed.id },
        })
      ).status(),
    ).toBe(201);
    const base = `/api/gardens/${garden.id}`;
    const today = new Date().toISOString().slice(0, 10);

    // The lookup offers the potato's pests first; any member may read it.
    const lookup = (await (
      await viewer.get(`${base}/pests?bedId=${bed.id}`)
    ).json()) as LookupItem[];
    const beetle = lookup.find((p) => p.id === 'colorado-potato-beetle');
    expect(beetle).toMatchObject({ source: 'catalog', attacksBed: true });
    expect(lookup.findIndex((p) => !p.attacksBed)).toBeGreaterThan(
      lookup.findIndex((p) => p.id === 'colorado-potato-beetle'),
    );
    expect((await stranger.get(`${base}/pests`)).status()).toBe(404);
    expect((await owner.get(`${base}/pests?bedId=not-a-bed`)).status()).toBe(404);

    // A beetle marked not a problem here is named again once it is seen.
    expect(
      (
        await owner.post(`${base}/reminders/ignore-pest`, {
          data: { pestId: 'colorado-potato-beetle' },
        })
      ).status(),
    ).toBe(204);
    const sighting = {
      bedId: bed.id,
      plantingId,
      pest: { source: 'catalog', id: 'colorado-potato-beetle' },
      seenOn: today,
      severity: 'spreading',
      note: 'Larvae under the leaves',
    };
    expect((await viewer.post(`${base}/pest-sightings`, { data: sighting })).status()).toBe(403);
    expect((await stranger.post(`${base}/pest-sightings`, { data: sighting })).status()).toBe(404);
    const recorded = await owner.post(`${base}/pest-sightings`, { data: sighting });
    expect(recorded.status(), await recorded.text()).toBe(201);
    const seen = (await recorded.json()) as Sighting;
    expect(seen).toMatchObject({
      pest: { source: 'catalog', id: 'colorado-potato-beetle', name: 'Colorado potato beetle' },
      severity: 'spreading',
    });
    const reminders = (await (await owner.get(`${base}/reminders?asOf=${today}`)).json()) as {
      ignoredPests?: Array<{ id: string }>;
    };
    expect(reminders.ignoredPests ?? []).toEqual([]);

    // What to do about it, for any member; a pest the catalog lacks has none.
    const guidance = (await (await viewer.get(`${base}/pests/colorado-potato-beetle`)).json()) as {
      id: string;
      controls: { cultural: string[] };
    };
    expect(guidance.id).toBe('colorado-potato-beetle');
    expect(guidance.controls.cultural.length).toBeGreaterThan(0);
    expect((await owner.get(`${base}/pests/earwigs`)).status()).toBe(404);
    expect((await stranger.get(`${base}/pests/colorado-potato-beetle`)).status()).toBe(404);

    // Refused: no pest, a free-text pest, a pest the catalog lacks, a future day.
    const refused = async (data: unknown) =>
      (await owner.post(`${base}/pest-sightings`, { data })).status();
    expect(await refused({ ...sighting, pest: undefined })).toBe(400);
    expect(await refused({ ...sighting, pest: { source: 'typed', id: 'earwigs' } })).toBe(400);
    expect(await refused({ ...sighting, pest: { source: 'catalog', id: 'earwigs' } })).toBe(404);
    expect(await refused({ ...sighting, seenOn: '2999-01-01' })).toBe(400);
    expect(await refused({ ...sighting, severity: 'awful' })).toBe(400);

    // The property's own pest, for something the catalog lacks.
    const own = (data: unknown) => owner.post(`${base}/own-pests`, { data });
    expect((await own({ name: 'Aphids', crops: ['potato'] })).status()).toBe(409);
    expect((await own({ name: 'Earwigs', crops: ['no-such-crop'] })).status()).toBe(400);
    expect(
      (
        await viewer.post(`${base}/own-pests`, { data: { name: 'Earwigs', crops: ['potato'] } })
      ).status(),
    ).toBe(403);
    const earwigsRes = await own({ name: 'Earwigs', crops: ['potato'] });
    expect(earwigsRes.status(), await earwigsRes.text()).toBe(201);
    const earwigs = (await earwigsRes.json()) as { id: string };
    expect((await own({ name: 'earwigs', crops: ['potato'] })).status()).toBe(409);
    // Renaming answers the pest as the schema gives it, and nothing more (ADR 0059).
    const renamed = await owner.patch(`${base}/own-pests/${earwigs.id}`, {
      data: { name: 'Common earwigs', crops: ['potato'] },
    });
    expect(renamed.status(), await renamed.text()).toBe(200);
    expect(await renamed.json()).toEqual({
      id: earwigs.id,
      name: 'Common earwigs',
      crops: ['potato'],
      sightings: 0,
    });
    const ownSeen = (await (
      await owner.post(`${base}/pest-sightings`, {
        data: { ...sighting, pest: { source: 'property', id: earwigs.id }, severity: 'few' },
      })
    ).json()) as Sighting;
    expect(ownSeen.pest).toEqual({ source: 'property', id: earwigs.id, name: 'Common earwigs' });

    // Viewers read both lists; the bed's sightings, newest first.
    const listed = (await (
      await viewer.get(`${base}/pest-sightings?bedId=${bed.id}`)
    ).json()) as Sighting[];
    expect(listed.map((s) => s.id).sort()).toEqual([seen.id, ownSeen.id].sort());
    expect(
      ((await (await viewer.get(`${base}/own-pests`)).json()) as Array<{ sightings: number }>)[0]
        ?.sightings,
    ).toBe(1);

    // A pest with sightings stays; once they are gone, it can go.
    expect((await owner.delete(`${base}/own-pests/${earwigs.id}`)).status()).toBe(409);
    expect(
      (
        await owner.patch(`${base}/pest-sightings/${seen.id}`, { data: { severity: 'damaging' } })
      ).status(),
    ).toBe(200);
    expect((await viewer.delete(`${base}/pest-sightings/${ownSeen.id}`)).status()).toBe(403);
    expect((await owner.delete(`${base}/pest-sightings/${ownSeen.id}`)).status()).toBe(204);
    expect((await owner.delete(`${base}/pest-sightings/not-an-id`)).status()).toBe(404);
    expect((await owner.delete(`${base}/own-pests/${earwigs.id}`)).status()).toBe(204);
  });
});

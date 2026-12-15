import { describe, expect, test } from 'vitest';
import { fixturePlace } from './fixture-place';
import { API_ORIGIN, liveEnabled, LiveClient, uniqueEmail } from './live-http';

/** What a calendar app gets: no cookie, only the link. */
async function subscribe(token: string) {
  return fetch(`${API_ORIGIN}/api/calendar.ics?token=${token}`);
}

describe.skipIf(!liveEnabled)('calendar feed http (ADR 0055)', () => {
  test('a member’s link shows the property’s tasks until it is replaced, turned off, or they leave', async () => {
    const owner = new LiveClient();
    const viewer = new LiveClient();
    const stranger = new LiveClient();
    await owner.register(uniqueEmail('feed-owner'));
    const viewerUser = await viewer.register(uniqueEmail('feed-viewer'));
    await stranger.register(uniqueEmail('feed-stranger'));
    const garden = (await (
      await owner.post('/api/gardens', { data: { place: fixturePlace, name: 'Feed plot' } })
    ).json()) as { id: string };
    await owner.post(`/api/gardens/${garden.id}/members`, {
      data: { email: viewerUser.email, role: 'viewer' },
    });
    const search = await owner.get('/api/plants?q=Tomato&pageSize=20');
    const plant = (
      (await search.json()) as { items: { id: string; cultivar: string | null }[] }
    ).items.find((p) => !p.cultivar)!;
    await owner.post(`/api/gardens/${garden.id}/plantings`, {
      data: { id: crypto.randomUUID(), plantId: plant.id, plantedOn: '2026-05-01' },
    });
    const feedPath = `/api/gardens/${garden.id}/calendar-feed`;

    expect(await (await viewer.get(feedPath)).json()).toEqual({ madeAt: null });
    const made = await viewer.post(feedPath);
    expect(made.status()).toBe(201);
    const { token } = (await made.json()) as { token: string };
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(((await (await viewer.get(feedPath)).json()) as { madeAt: string }).madeAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T/,
    );

    const feed = await subscribe(token);
    expect(feed.status).toBe(200);
    expect(feed.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(feed.headers.get('cache-control')).toBe('no-store');
    const ics = await feed.text();
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics).toContain('X-WR-CALNAME:Feed plot (Hedgerow)');
    expect(ics).toContain('SUMMARY:Harvest Tomato');

    // A new link stops the old one; turning it off stops the new one.
    const { token: second } = (await (await viewer.post(feedPath)).json()) as { token: string };
    expect((await subscribe(token)).status).toBe(404);
    expect((await subscribe(second)).status).toBe(200);
    expect((await viewer.delete(feedPath)).status()).toBe(204);
    expect((await subscribe(second)).status).toBe(404);

    // Leaving the property stops the member's link.
    const { token: third } = (await (await viewer.post(feedPath)).json()) as { token: string };
    await viewer.delete(`/api/gardens/${garden.id}/members/${viewerUser.id}`);
    expect((await subscribe(third)).status).toBe(404);

    expect((await stranger.post(feedPath)).status()).toBe(404);
    expect((await subscribe('not-a-token')).status).toBe(404);
    expect((await fetch(`${API_ORIGIN}/api/calendar.ics`)).status).toBe(404);
  });
});

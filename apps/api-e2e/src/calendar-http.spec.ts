import { HONOLULU_PLACE } from '@hedgerow/garden-place';
import { fixturePlace } from './fixture-place';
import { describe, expect, test } from 'vitest';
import { liveEnabled, LiveClient } from './live-http';

describe.skipIf(!liveEnabled)('calendar http', () => {
  type CalendarDto = {
    gardenId: string;
    myRole: string;
    windowsAvailable: boolean;
    hardinessZone: number | null;
    lastFrost: { month: number; day: number } | null;
    firstFrost: { month: number; day: number } | null;
    entries: Array<{
      plantId: string;
      commonName: string;
      zoneMismatch: boolean | null;
      windows: {
        indoorStart: { earliest: { month: number; day: number } } | null;
        outdoorSow: { earliest: { month: number; day: number } } | null;
        transplant: unknown;
        harvest: unknown;
      };
    }>;
    page: number;
    pageSize: number;
    total: number;
  };

  type GardenDetail = { id: string };

  async function register(request: LiveClient, email: string) {
    const res = await request.post('/api/auth/register', {
      data: { email, password: 'password123' },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return ((await res.json()) as { user: { id: string; email: string } }).user;
  }

  async function createGarden(
    request: LiveClient,
    name: string,
    frost?: {
      lastDay: number;
    },
  ) {
    const created = await request.post('/api/gardens', { data: { name, place: fixturePlace } });
    expect(created.status()).toBe(201);
    const garden = (await created.json()) as GardenDetail;
    const saved = await request.patch(`/api/gardens/${garden.id}`, {
      data: {
        hardinessZone: 7,
        lastFrost: { month: 4, day: frost?.lastDay ?? 15 },
        firstFrost: { month: 10, day: 20 },
      },
    });
    expect(saved.ok()).toBeTruthy();
    return garden;
  }

  async function findPlant(request: LiveClient, name: string) {
    const res = await request.get(`/api/plants?q=${encodeURIComponent(name)}&pageSize=100`);
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as {
      items: Array<{ id: string; commonName: string; cultivar: string | null }>;
    };
    // The crop's own row, not one of its varieties (they share the name).
    const plant = body.items.find((p) => p.commonName === name && !p.cultivar);
    expect(plant, `missing plant ${name}`).toBeTruthy();
    return plant!;
  }

  function errorCode(body: unknown): string | undefined {
    if (body && typeof body === 'object' && 'error' in body) {
      return (body as { error?: { code?: string } }).error?.code;
    }
    return undefined;
  }

  function errorMessage(body: unknown): string | undefined {
    if (body && typeof body === 'object' && 'error' in body) {
      return (body as { error?: { message?: string } }).error?.message;
    }
    return undefined;
  }

  test('where it rarely frosts, windows follow the monthly temperatures', async () => {
    const owner = new LiveClient();
    await register(owner, `warm-${Date.now()}@example.com`);
    const created = await owner.post('/api/gardens', {
      data: { name: 'Warm plot', place: HONOLULU_PLACE },
    });
    expect(created.status()).toBe(201);
    const garden = (await created.json()) as GardenDetail & {
      frostFree: boolean;
      seasonNotice: string;
    };
    expect(garden.frostFree).toBe(true);
    expect(garden.seasonNotice).toMatch(/rarely frosts here/);

    const tomato = await findPlant(owner, 'Tomato');
    const added = await owner.post(`/api/gardens/${garden.id}/calendar`, {
      data: { plantId: tomato.id },
    });
    const calendar = (await added.json()) as CalendarDto;
    expect(calendar.windowsAvailable).toBe(true);
    expect(calendar.entries[0]?.windows.transplant).toEqual({
      earliest: { month: 1, day: 1 },
      latest: { month: 12, day: 31 },
      wrapsYear: false,
    });
  });

  test('the catalog filters by family and by what can be sown now at a property', async () => {
    const stamp = Date.now();
    const owner = new LiveClient();
    const stranger = new LiveClient();
    await register(owner, `sow-now-${stamp}@example.com`);
    await register(stranger, `sow-now-stranger-${stamp}@example.com`);
    const garden = await createGarden(owner, 'Sow now');
    const tomato = (await findPlant(owner, 'Tomato')) as { id: string; family?: string | null };
    type Page = { items: Array<{ id: string; family?: string | null }>; totalCount: number };
    const list = async (client: LiveClient, query: string) => {
      const res = await client.get(`/api/plants?pageSize=100&${query}`);
      return { status: res.status(), body: (await res.json()) as Page };
    };

    const families = (await (await owner.get('/api/plants/families')).json()) as string[];
    expect(families).toContain(tomato.family);
    const byFamily = await list(owner, `family=${encodeURIComponent(tomato.family!)}`);
    expect(byFamily.body.items.map((p) => p.id)).toContain(tomato.id);
    expect(byFamily.body.items.every((p) => p.family === tomato.family)).toBe(true);

    // Tomato transplants from a week after last frost (15 April).
    const added = await owner.post(`/api/gardens/${garden.id}/calendar`, {
      data: { plantId: tomato.id },
    });
    const transplant = ((await added.json()) as CalendarDto).entries[0]!.windows.transplant as {
      earliest: { month: number; day: number };
    };
    const pad = (n: number) => String(n).padStart(2, '0');
    const opens = `2025-${pad(transplant.earliest.month)}-${pad(transplant.earliest.day)}`;
    const now = await list(owner, `sowNowFor=${garden.id}&asOf=${opens}&q=Tomato`);
    expect(now.status).toBe(200);
    expect(now.body.items.map((p) => p.id)).toContain(tomato.id);
    const winter = await list(owner, `sowNowFor=${garden.id}&asOf=2025-12-15&q=Tomato`);
    expect(winter.body.items.map((p) => p.id)).not.toContain(tomato.id);

    expect((await list(stranger, `sowNowFor=${garden.id}`)).status).toBe(404);
    expect((await list(owner, `sowNowFor=${garden.id}&asOf=15-12-2025`)).status).toBe(400);
  });

  test('unauthenticated calendar routes return 401', async () => {
    const request = new LiveClient();
    const get = await request.get('/api/gardens/11111111-1111-4111-8111-111111111111/calendar');
    expect(get.status()).toBe(401);
  });

  test('non-member GET is 404 and incomplete frost sets windowsAvailable false', async () => {
    const stamp = Date.now();
    const owner = new LiveClient();
    const stranger = new LiveClient();
    try {
      await register(owner, `cal-api-owner-${stamp}@example.com`);
      await register(stranger, `cal-api-stranger-${stamp}@example.com`);
      const created = await owner.post('/api/gardens', {
        data: { place: fixturePlace, name: 'Bare frost' },
      });
      const garden = (await created.json()) as GardenDetail;
      const cleared = await owner.patch(`/api/gardens/${garden.id}`, {
        data: { hardinessZone: null, lastFrost: null, firstFrost: null },
      });
      expect(cleared.ok(), await cleared.text()).toBeTruthy();
      const tomato = await findPlant(owner, 'Tomato');
      const added = await owner.post(`/api/gardens/${garden.id}/calendar`, {
        data: { plantId: tomato.id },
      });
      expect(added.status()).toBe(201);
      const calendar = (await added.json()) as CalendarDto;
      expect(calendar.windowsAvailable).toBe(false);
      expect(calendar.entries[0]?.windows.indoorStart).toBeNull();
      expect(JSON.stringify(calendar)).not.toContain('emphasized');

      const strangerGet = await stranger.get(`/api/gardens/${garden.id}/calendar`);
      expect(strangerGet.status()).toBe(404);
      expect(errorCode(await strangerGet.json())).toBe('NOT_FOUND');
    } finally {
      owner.dispose();
      stranger.dispose();
    }
  });

  test('SC-003 same plant on two gardens with different last frost', async () => {
    const owner = new LiveClient();
    try {
      await register(owner, `cal-sc003-${Date.now()}@example.com`);
      const early = await createGarden(owner, 'Early frost', { lastDay: 1 });
      const late = await createGarden(owner, 'Late frost', { lastDay: 30 });
      const tomato = await findPlant(owner, 'Tomato');
      await owner.post(`/api/gardens/${early.id}/calendar`, { data: { plantId: tomato.id } });
      await owner.post(`/api/gardens/${late.id}/calendar`, { data: { plantId: tomato.id } });
      const a = (await (
        await owner.get(`/api/gardens/${early.id}/calendar`)
      ).json()) as CalendarDto;
      const b = (await (await owner.get(`/api/gardens/${late.id}/calendar`)).json()) as CalendarDto;
      expect(a.entries[0]?.windows.indoorStart?.earliest).not.toEqual(
        b.entries[0]?.windows.indoorStart?.earliest,
      );
      expect(a.entries[0]?.windows.outdoorSow).toBeNull();
      expect(b.entries[0]?.windows.outdoorSow).toBeNull();
    } finally {
      owner.dispose();
    }
  });

  test('POST 201 then 200, DELETE 204 twice, viewer 403, stranger 404, unknown plant 404', async () => {
    const stamp = Date.now();
    const owner = new LiveClient();
    const friend = new LiveClient();
    const stranger = new LiveClient();
    try {
      await register(owner, `cal-mut-owner-${stamp}@example.com`);
      const friendUser = await register(friend, `cal-mut-friend-${stamp}@example.com`);
      await register(stranger, `cal-mut-stranger-${stamp}@example.com`);
      const garden = await createGarden(owner, 'Mutate bed');
      const tomato = await findPlant(owner, 'Tomato');

      const first = await owner.post(`/api/gardens/${garden.id}/calendar`, {
        data: { plantId: tomato.id },
      });
      expect(first.status()).toBe(201);
      const dup = await owner.post(`/api/gardens/${garden.id}/calendar`, {
        data: { plantId: tomato.id },
      });
      expect(dup.status()).toBe(200);
      expect(((await dup.json()) as CalendarDto).total).toBe(1);

      const unknown = await owner.post(`/api/gardens/${garden.id}/calendar`, {
        data: { plantId: '11111111-1111-4111-8111-111111111111' },
      });
      expect(unknown.status()).toBe(404);
      expect(errorMessage(await unknown.json())).toBe('Plant not found');

      await owner.post(`/api/gardens/${garden.id}/members`, {
        data: { email: friendUser.email, role: 'viewer' },
      });
      const viewerPost = await friend.post(`/api/gardens/${garden.id}/calendar`, {
        data: { plantId: tomato.id },
      });
      expect(viewerPost.status()).toBe(403);
      expect(errorMessage(await viewerPost.json())).toBe('Viewers cannot update this calendar');
      const viewerDel = await friend.delete(`/api/gardens/${garden.id}/calendar/${tomato.id}`);
      expect(viewerDel.status()).toBe(403);

      const strangerGet = await stranger.get(`/api/gardens/${garden.id}/calendar`);
      expect(strangerGet.status()).toBe(404);
      const strangerDel = await stranger.delete(`/api/gardens/${garden.id}/calendar/${tomato.id}`);
      expect(strangerDel.status()).toBe(404);

      const del1 = await owner.delete(`/api/gardens/${garden.id}/calendar/${tomato.id}`);
      expect(del1.status()).toBe(204);
      const del2 = await owner.delete(`/api/gardens/${garden.id}/calendar/${tomato.id}`);
      expect(del2.status()).toBe(204);
    } finally {
      owner.dispose();
      friend.dispose();
      stranger.dispose();
    }
  });
});

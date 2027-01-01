import { describe, expect, test } from 'vitest';
import { fixturePlace } from './fixture-place';
import { liveEnabled, LiveClient, uniqueEmail } from './live-http';

describe.skipIf(!liveEnabled)('CSV export http (#301)', () => {
  test('a viewer downloads plantings and harvests; a stranger and an unknown file get 404', async () => {
    const owner = new LiveClient();
    const viewer = new LiveClient();
    const stranger = new LiveClient();
    await owner.register(uniqueEmail('export-owner'));
    const viewerUser = await viewer.register(uniqueEmail('export-viewer'));
    await stranger.register(uniqueEmail('export-stranger'));
    const garden = (await (
      await owner.post('/api/gardens', { data: { place: fixturePlace, name: 'Export plot' } })
    ).json()) as { id: string };
    await owner.post(`/api/gardens/${garden.id}/members`, {
      data: { email: viewerUser.email, role: 'viewer' },
    });
    const search = await owner.get('/api/plants?q=Tomato&pageSize=20');
    const plant = (
      (await search.json()) as { items: { id: string; cultivar: string | null }[] }
    ).items.find((p) => !p.cultivar)!;
    const id = crypto.randomUUID();
    const created = await owner.post(`/api/gardens/${garden.id}/plantings`, {
      data: { id, plantId: plant.id, plantedOn: '2026-05-01' },
    });
    // The season a new planting joins is the open one: the calendar year until one is closed.
    const { currentSeasonYear: season } = (await created.json()) as { currentSeasonYear: number };
    await owner.patch(`/api/gardens/${garden.id}/plantings/${id}`, {
      data: { note: '=1+1' },
    });
    await owner.post(`/api/gardens/${garden.id}/plantings/${id}/harvests`, {
      data: { harvestedOn: '2026-07-01', grams: 1500, count: 4 },
    });

    const plantings = await viewer.get(`/api/gardens/${garden.id}/export/plantings.csv`);
    expect(plantings.status()).toBe(200);
    expect(plantings.header('content-type')).toBe('text/csv; charset=utf-8');
    expect(plantings.header('content-disposition')).toMatch(
      /^attachment; filename="export-plot-plantings-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(plantings.header('cache-control')).toBe('no-store');
    const rows = (await plantings.text()).trim().split('\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatch(/^Tomato,,.*,2026-05-01,.*,'=1\+1,/);

    const harvests = await viewer.get(`/api/gardens/${garden.id}/export/harvests.csv`);
    expect((await harvests.text()).trim().split('\r\n')[1]).toBe(
      `2026-07-01,Tomato,,${season},,3.31,4,${id}`,
    );

    expect((await stranger.get(`/api/gardens/${garden.id}/export/plantings.csv`)).status()).toBe(
      404,
    );
    expect((await owner.get(`/api/gardens/${garden.id}/export/constructor`)).status()).toBe(404);
  });
});

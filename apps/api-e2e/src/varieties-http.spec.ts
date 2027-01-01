// Live HTTP test for a property's own varieties (#308): who may do what, one
// name per plant, a variety kept while a planting uses it, plantings and
// packets named by it, and a backup that carries it to a restored property.
import { describe, expect, test } from 'vitest';
import type {
  GardenVarietiesDto,
  GardenVarietyDto,
  PlantingListDto,
  RestoreResultDto,
  SeedPacketsDto,
} from '@hedgerow/shared-types';
import { readArchive } from './backup-archive';
import { fixturePlace } from './fixture-place';
import { liveEnabled, LiveClient, uniqueEmail } from './live-http';

/** A property, its owner, a viewer, a stranger, and the catalog's carrot and onion. */
async function property() {
  const owner = new LiveClient();
  const viewer = new LiveClient();
  const stranger = new LiveClient();
  await owner.register(uniqueEmail('variety-owner'));
  const viewerUser = await viewer.register(uniqueEmail('variety-viewer'));
  await stranger.register(uniqueEmail('variety-stranger'));
  const garden = (await (
    await owner.post('/api/gardens', {
      data: { place: fixturePlace, name: `Variety plot ${Date.now()}` },
    })
  ).json()) as { id: string };
  const base = `/api/gardens/${garden.id}`;
  await owner.post(`${base}/members`, { data: { email: viewerUser.email, role: 'viewer' } });
  const crop = async (name: string) => {
    const search = (await (await owner.get(`/api/plants?q=${name}&pageSize=20`)).json()) as {
      items: Array<{ id: string; commonName: string; cultivar: string | null }>;
    };
    return search.items.find((p) => p.commonName === name && !p.cultivar)!;
  };
  return {
    owner,
    viewer,
    stranger,
    base,
    carrot: await crop('Carrot'),
    onion: await crop('Onion'),
  };
}

describe.skipIf(!liveEnabled)('varieties http (#308)', () => {
  test('owners keep varieties; viewers read them; strangers find nothing', async () => {
    const p = await property();
    const varieties = `${p.base}/varieties`;
    const body = {
      plantId: p.carrot.id,
      name: "Gran's Red",
      note: 'From Cork',
      daysToMaturity: 70,
    };
    expect((await p.viewer.post(varieties, { data: body })).status()).toBe(403);
    expect((await p.stranger.get(varieties)).status()).toBe(404);
    const added = await p.owner.post(varieties, { data: body });
    expect(added.status(), await added.text()).toBe(201);
    const variety = (await added.json()) as GardenVarietyDto;
    expect(variety).toMatchObject({ commonName: 'Carrot', name: "Gran's Red", daysToMaturity: 70 });
    // The same name for the same plant, in any case, is the same variety.
    expect(
      (await p.owner.post(varieties, { data: { ...body, name: "GRAN'S red" } })).status(),
    ).toBe(409);

    const seen = (await (await p.viewer.get(varieties)).json()) as GardenVarietiesDto;
    expect(seen.myRole).toBe('viewer');
    expect(seen.varieties.map((v) => v.id)).toEqual([variety.id]);

    const changed = await p.owner.patch(`${varieties}/${variety.id}`, {
      data: { daysToMaturity: null, note: '' },
    });
    expect(changed.status(), await changed.text()).toBe(200);
    expect(await changed.json()).toMatchObject({
      name: "Gran's Red",
      note: null,
      daysToMaturity: null,
    });
    expect((await p.viewer.delete(`${varieties}/${variety.id}`)).status()).toBe(403);
    expect((await p.owner.delete(`${varieties}/${variety.id}`)).status()).toBe(204);
    expect(
      (await p.owner.patch(`${varieties}/${variety.id}`, { data: { name: 'X' } })).status(),
    ).toBe(404);
  });

  test('refuses an unknown plant, a blank name, too many days, and an empty change', async () => {
    const p = await property();
    const varieties = `${p.base}/varieties`;
    const post = (data: object) => p.owner.post(varieties, { data });
    expect((await post({ plantId: crypto.randomUUID(), name: 'X' })).status()).toBe(404);
    expect((await post({ plantId: p.carrot.id, name: '  ' })).status()).toBe(400);
    expect((await post({ plantId: p.carrot.id, name: 'X', daysToMaturity: 731 })).status()).toBe(
      400,
    );
    const { id } = (await (await post({ plantId: p.carrot.id, name: 'X' })).json()) as {
      id: string;
    };
    expect((await p.owner.patch(`${varieties}/${id}`, { data: {} })).status()).toBe(400);
  });

  test('plantings and packets are named by their variety, which stays while they use it', async () => {
    const p = await property();
    const variety = (await (
      await p.owner.post(`${p.base}/varieties`, {
        data: { plantId: p.carrot.id, name: 'Red Core' },
      })
    ).json()) as GardenVarietyDto;
    // A variety is of one plant only.
    const onion = await p.owner.post(`${p.base}/plantings`, {
      data: { plantId: p.onion.id, varietyId: variety.id },
    });
    expect(onion.status()).toBe(400);
    const created = await p.owner.post(`${p.base}/plantings`, {
      data: { plantId: p.carrot.id, varietyId: variety.id },
    });
    expect(created.status(), await created.text()).toBe(201);
    const list = (await created.json()) as PlantingListDto;
    expect(list.plantings[0]).toMatchObject({ varietyId: variety.id, cultivar: 'Red Core' });
    expect(list.varieties).toEqual([{ id: variety.id, plantId: p.carrot.id, name: 'Red Core' }]);

    await p.owner.post(`${p.base}/seed-packets`, {
      data: { plantId: p.carrot.id, varietyId: variety.id, seeds: 200 },
    });
    const packets = (await (await p.owner.get(`${p.base}/seed-packets`)).json()) as SeedPacketsDto;
    expect(packets.packets[0]).toMatchObject({ varietyId: variety.id, cultivar: 'Red Core' });

    const refused = await p.owner.delete(`${p.base}/varieties/${variety.id}`);
    expect(refused.status()).toBe(409);
    expect(await refused.text()).toContain('use this variety');
    const planting = list.plantings[0]!;
    const plain = await p.owner.patch(`${p.base}/plantings/${planting.id}`, {
      data: { varietyId: null },
    });
    expect(await plain.json()).toMatchObject({ varietyId: null, cultivar: null });
  });

  test('a backup carries varieties, and the plantings of them, to the restored property', async () => {
    const p = await property();
    const variety = (await (
      await p.owner.post(`${p.base}/varieties`, {
        data: { plantId: p.carrot.id, name: 'Red Core', note: 'Saved', daysToMaturity: 75 },
      })
    ).json()) as GardenVarietyDto;
    await p.owner.post(`${p.base}/plantings`, {
      data: { plantId: p.carrot.id, varietyId: variety.id },
    });
    const download = (await p.owner.get(`${p.base}/export/backup.tar`)).bytes();
    const { backup } = await readArchive(download);
    expect(backup.varieties).toEqual([
      expect.objectContaining({ name: 'Red Core', note: 'Saved', daysToMaturity: 75 }),
    ]);
    const restored = await p.owner.postFile(
      '/api/gardens/restore',
      new Blob([download], { type: 'application/x-tar' }),
    );
    expect(restored.status(), await restored.text()).toBe(201);
    const { gardenId } = (await restored.json()) as RestoreResultDto;
    const again = (await (
      await p.owner.get(`/api/gardens/${gardenId}/plantings`)
    ).json()) as PlantingListDto;
    expect(again.plantings.map((x) => x.cultivar)).toEqual(['Red Core']);
    expect(again.varieties?.[0]?.id).not.toBe(variety.id);
  });
});

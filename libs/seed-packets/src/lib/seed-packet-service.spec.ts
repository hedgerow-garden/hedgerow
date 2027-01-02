import { describe, expect, it } from 'vitest';
import type { GardenRole } from '@hedgerow/shared-types';
import {
  SeedPacketService,
  type SeedPacketRow,
  type SeedPacketStore,
  type SowableThisWeek,
} from './seed-packet-service';

const TODAY = '2027-05-10';

const plants: Record<
  string,
  { commonName: string; cultivar: string | null; keeps: number | null }
> = {
  carrot: { commonName: 'Carrot', cultivar: null, keeps: 3 },
  nantes: { commonName: 'Carrot', cultivar: 'Nantes', keeps: 3 },
  onion: { commonName: 'Onion', cultivar: null, keeps: 1 },
  mystery: { commonName: 'Mystery', cultivar: null, keeps: null },
};

/** Property g1's own varieties. */
const varieties: Record<string, { plantId: string; name: string }> = {
  gran: { plantId: 'carrot', name: "Gran's" },
};

/** Property g1, where carrots can be sown this week and onions cannot. */
function setup(role: GardenRole | null = 'collaborator') {
  const rows = new Map<string, SeedPacketRow>();
  let next = 0;
  const asked: string[][] = [];
  const store: SeedPacketStore = {
    list: async (gardenId) =>
      gardenId === 'g1'
        ? [...rows.values()].sort((a, b) => a.commonName.localeCompare(b.commonName))
        : [],
    get: async (gardenId, id) => (gardenId === 'g1' ? (rows.get(id) ?? null) : null),
    insert: async ({ gardenId: _gardenId, plantId, ...fields }) => {
      const id = `s${++next}`;
      const plant = plants[plantId]!;
      rows.set(id, {
        id,
        plantId,
        commonName: plant.commonName,
        cultivar: (fields.varietyId && varieties[fields.varietyId]?.name) || plant.cultivar,
        viabilityYears: plant.keeps,
        ...fields,
      });
      return id;
    },
    update: async (_gardenId, id, patch) => {
      const row = { ...rows.get(id)!, ...patch };
      const variety = row.varietyId ? varieties[row.varietyId] : undefined;
      rows.set(id, { ...row, cultivar: variety?.name ?? plants[row.plantId]!.cultivar });
    },
    delete: async (_gardenId, id) => {
      rows.delete(id);
    },
    plantExists: async (plantId) => plantId in plants,
  };
  const sowable: SowableThisWeek = async (_gardenId, _userId, _asOf, plantIds) => {
    asked.push(plantIds);
    return new Set(plantIds.filter((id) => id === 'carrot' || id === 'nantes'));
  };
  const memberships = {
    get: async (gardenId: string, userId: string) =>
      gardenId === 'g1' && userId === 'u1' && role ? { role } : null,
  };
  const findVariety = async (gardenId: string, id: string) => {
    const variety = gardenId === 'g1' ? varieties[id] : undefined;
    return variety ? { id, plantId: variety.plantId } : null;
  };
  return { service: new SeedPacketService(memberships, store, sowable, findVariety), asked };
}

describe('SeedPacketService', () => {
  it('adds a packet and gives it back with its viability and whether it can be sown now', async () => {
    const { service } = setup();
    const packet = await service.add(
      'g1',
      'u1',
      { plantId: 'carrot', packedForYear: 2026, grams: 2.5, note: '  ' },
      TODAY,
    );
    expect(packet).toMatchObject({
      plantId: 'carrot',
      commonName: 'Carrot',
      packedForYear: 2026,
      grams: 2.5,
      seeds: null,
      note: null,
      viability: { status: 'good', goodThrough: 2028 },
      sowThisWeek: true,
    });
  });

  it('lists packets A to Z, judging viability for the member’s season', async () => {
    const { service, asked } = setup();
    await service.add('g1', 'u1', { plantId: 'onion', packedForYear: 2026, seeds: 200 }, TODAY);
    await service.add('g1', 'u1', { plantId: 'carrot' }, TODAY);
    await service.add('g1', 'u1', { plantId: 'carrot', packedForYear: 2027 }, TODAY);
    asked.length = 0;
    const { myRole, packets } = await service.list('g1', 'u1', TODAY);
    expect(myRole).toBe('collaborator');
    expect(packets.map((p) => [p.commonName, p.viability.status, p.sowThisWeek])).toEqual([
      ['Carrot', 'unknown', true],
      ['Carrot', 'good', true],
      ['Onion', 'old', false],
    ]);
    // Each plant is asked about once.
    expect(asked).toEqual([['carrot', 'onion']]);
  });

  it('asks the calendar nothing for a property with no packets', async () => {
    const { service, asked } = setup('viewer');
    expect((await service.list('g1', 'u1', TODAY)).packets).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('changes only the fields given, and an empty note clears it', async () => {
    const { service } = setup();
    const { id } = await service.add(
      'g1',
      'u1',
      { plantId: 'carrot', grams: 3, seeds: 2000, note: 'From the swap' },
      TODAY,
    );
    const changed = await service.change(
      'g1',
      'u1',
      { id: id, patch: { grams: 1, note: '' } },
      TODAY,
    );
    expect(changed).toMatchObject({ grams: 1, seeds: 2000, note: null });
    expect(
      (await service.change('g1', 'u1', { id: id, patch: { seeds: null } }, TODAY)).seeds,
    ).toBeNull();
  });

  it("keeps a packet of the property's own variety, named by it, and changes it back", async () => {
    const { service } = setup();
    const packet = await service.add('g1', 'u1', { plantId: 'carrot', varietyId: 'gran' }, TODAY);
    expect(packet).toMatchObject({ varietyId: 'gran', cultivar: "Gran's" });
    const plain = await service.change(
      'g1',
      'u1',
      { id: packet.id, patch: { varietyId: null } },
      TODAY,
    );
    expect(plain).toMatchObject({ varietyId: null, cultivar: null });
  });

  it("refuses a variety of another plant, or one the property doesn't have", async () => {
    const { service } = setup();
    await expect(
      service.add('g1', 'u1', { plantId: 'onion', varietyId: 'gran' }, TODAY),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'That variety is of another plant',
    });
    const { id } = await service.add('g1', 'u1', { plantId: 'onion' }, TODAY);
    await expect(
      service.change('g1', 'u1', { id: id, patch: { varietyId: 'gran' } }, TODAY),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.add('g1', 'u1', { plantId: 'carrot', varietyId: 'nope' }, TODAY),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Variety not found' });
  });

  it('deletes a packet', async () => {
    const { service } = setup();
    const { id } = await service.add('g1', 'u1', { plantId: 'carrot' }, TODAY);
    await service.remove('g1', 'u1', id);
    expect((await service.list('g1', 'u1', TODAY)).packets).toEqual([]);
  });

  it('refuses a plant the catalog lacks, and a packet the property lacks', async () => {
    const { service } = setup();
    await expect(service.add('g1', 'u1', { plantId: 'kale' }, TODAY)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Plant not found',
    });
    await expect(
      service.change('g1', 'u1', { id: 'nope', patch: { grams: 1 } }, TODAY),
    ).rejects.toMatchObject({
      message: 'Seed packet not found',
    });
    await expect(service.remove('g1', 'u1', 'nope')).rejects.toMatchObject({
      message: 'Seed packet not found',
    });
  });

  it('lets a viewer read but not change, and hides the property from others', async () => {
    const viewer = setup('viewer').service;
    await expect(viewer.list('g1', 'u1', TODAY)).resolves.toMatchObject({ myRole: 'viewer' });
    await expect(viewer.add('g1', 'u1', { plantId: 'carrot' }, TODAY)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.remove('g1', 'u1', 's1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const stranger = setup(null).service;
    await expect(stranger.list('g1', 'u1', TODAY)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

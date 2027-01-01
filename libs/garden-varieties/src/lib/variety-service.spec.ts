import { describe, expect, it } from 'vitest';
import type { GardenRole } from '@hedgerow/shared-types';
import {
  VarietyService,
  checkedVariety,
  type VarietyRow,
  type VarietyStore,
} from './variety-service';

const plants: Record<string, { commonName: string; cultivar: string | null }> = {
  tomato: { commonName: 'Tomato', cultivar: null },
  bean: { commonName: 'Bean', cultivar: null },
};

/** Property g1, with a store that keeps names unique per plant as the database does. */
function setup(role: GardenRole | null = 'collaborator') {
  const rows = new Map<string, VarietyRow & { nameNormalized: string }>();
  const inUse = new Set<string>();
  let next = 0;
  const taken = (plantId: string, nameNormalized: string, except?: string) =>
    [...rows.values()].some(
      (r) => r.id !== except && r.plantId === plantId && r.nameNormalized === nameNormalized,
    );
  const store: VarietyStore = {
    list: async (gardenId) =>
      gardenId === 'g1'
        ? [...rows.values()].sort(
            (a, b) => a.commonName.localeCompare(b.commonName) || a.name.localeCompare(b.name),
          )
        : [],
    get: async (gardenId, id) => (gardenId === 'g1' ? (rows.get(id) ?? null) : null),
    insert: async ({ gardenId: _gardenId, plantId, ...fields }) => {
      if (taken(plantId, fields.nameNormalized)) return null;
      const id = `v${++next}`;
      rows.set(id, { id, plantId, ...plants[plantId]!, ...fields });
      return id;
    },
    update: async (_gardenId, id, patch) => {
      const row = rows.get(id)!;
      if (patch.nameNormalized && taken(row.plantId, patch.nameNormalized, id)) return false;
      rows.set(id, { ...row, ...patch });
      return true;
    },
    delete: async (_gardenId, id) => {
      if (inUse.has(id)) return false;
      rows.delete(id);
      return true;
    },
    plantExists: async (plantId) => plantId in plants,
  };
  const memberships = {
    get: async (gardenId: string, userId: string) =>
      gardenId === 'g1' && userId === 'u1' && role ? { role } : null,
  };
  return { service: new VarietyService(memberships, store), inUse };
}

describe('VarietyService', () => {
  it('adds a variety of a catalog plant, trimmed, with a blank note cleared', async () => {
    const { service } = setup();
    const variety = await service.add('g1', 'u1', {
      plantId: 'tomato',
      name: "  Gran's Cork ",
      note: '  ',
      daysToMaturity: 70,
    });
    expect(variety).toMatchObject({
      plantId: 'tomato',
      commonName: 'Tomato',
      name: "Gran's Cork",
      note: null,
      daysToMaturity: 70,
    });
  });

  it('lists the varieties A to Z by plant, with the member’s role', async () => {
    const { service } = setup();
    await service.add('g1', 'u1', { plantId: 'tomato', name: 'Cork' });
    await service.add('g1', 'u1', { plantId: 'bean', name: 'Blue Lake' });
    const { myRole, varieties } = await service.list('g1', 'u1');
    expect(myRole).toBe('collaborator');
    expect(varieties.map((v) => [v.commonName, v.name])).toEqual([
      ['Bean', 'Blue Lake'],
      ['Tomato', 'Cork'],
    ]);
  });

  it('refuses a second variety of the same plant by the same name, in any case or spacing', async () => {
    const { service } = setup();
    await service.add('g1', 'u1', { plantId: 'tomato', name: "Gran's Cork" });
    await expect(
      service.add('g1', 'u1', { plantId: 'tomato', name: "gran's   cork" }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Another plant may use the name.
    await expect(
      service.add('g1', 'u1', { plantId: 'bean', name: "Gran's Cork" }),
    ).resolves.toMatchObject({ plantId: 'bean' });
  });

  it('changes only the fields given, and refuses a rename to a name in use', async () => {
    const { service } = setup();
    const cork = await service.add('g1', 'u1', {
      plantId: 'tomato',
      name: 'Cork',
      note: 'From Gran',
      daysToMaturity: 70,
    });
    await service.add('g1', 'u1', { plantId: 'tomato', name: 'Kerry' });
    const changed = await service.change('g1', 'u1', cork.id, { daysToMaturity: null });
    expect(changed).toMatchObject({ name: 'Cork', note: 'From Gran', daysToMaturity: null });
    expect((await service.change('g1', 'u1', cork.id, { note: ' ' })).note).toBeNull();
    await expect(service.change('g1', 'u1', cork.id, { name: 'KERRY' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('deletes a variety nothing uses, and refuses one a planting or packet uses', async () => {
    const { service, inUse } = setup();
    const cork = await service.add('g1', 'u1', { plantId: 'tomato', name: 'Cork' });
    inUse.add(cork.id);
    await expect(service.remove('g1', 'u1', cork.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    inUse.delete(cork.id);
    await service.remove('g1', 'u1', cork.id);
    expect((await service.list('g1', 'u1')).varieties).toEqual([]);
  });

  it('refuses a plant the catalog lacks, and a variety the property lacks', async () => {
    const { service } = setup();
    await expect(service.add('g1', 'u1', { plantId: 'kale', name: 'X' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Plant not found',
    });
    await expect(service.change('g1', 'u1', 'nope', { name: 'X' })).rejects.toMatchObject({
      message: 'Variety not found',
    });
    await expect(service.remove('g1', 'u1', 'nope')).rejects.toMatchObject({
      message: 'Variety not found',
    });
  });

  it('lets a viewer read but not change, and hides the property from others', async () => {
    const viewer = setup('viewer').service;
    await expect(viewer.list('g1', 'u1')).resolves.toMatchObject({ myRole: 'viewer' });
    await expect(viewer.add('g1', 'u1', { plantId: 'tomato', name: 'Cork' })).rejects.toMatchObject(
      { code: 'FORBIDDEN' },
    );
    await expect(viewer.remove('g1', 'u1', 'v1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(setup(null).service.list('g1', 'u1')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('checkedVariety', () => {
  const find = async (gardenId: string, id: string) =>
    gardenId === 'g1' && id === 'cork' ? { id, plantId: 'tomato' } : null;

  it('gives a variety of the same plant at the same property', async () => {
    await expect(checkedVariety(find, { gardenId: 'g1', plantId: 'tomato' }, 'cork')).resolves.toBe(
      'cork',
    );
  });

  it('passes null and undefined through without a lookup', async () => {
    const target = { gardenId: 'g1', plantId: 'tomato' };
    await expect(checkedVariety(find, target, null)).resolves.toBeNull();
    await expect(checkedVariety(find, target, undefined)).resolves.toBeUndefined();
  });

  it("refuses another property's variety and one of another plant", async () => {
    await expect(
      checkedVariety(find, { gardenId: 'g2', plantId: 'tomato' }, 'cork'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      checkedVariety(find, { gardenId: 'g1', plantId: 'bean' }, 'cork'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

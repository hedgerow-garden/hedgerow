import { describe, expect, it } from 'vitest';
import { createReminderMemory, noScouting } from './test-memory';

import { CareReminderService } from './care-reminder-service';
describe('CareReminderService', () => {
  it('requires valid asOf', async () => {
    const mem = createReminderMemory();
    await expect(mem.service.list(mem.gardenId, mem.ownerId, 'bad')).rejects.toMatchObject({
      message: 'Date must be YYYY-MM-DD',
    });
  });

  it('allows viewer to list', async () => {
    const mem = createReminderMemory();
    const list = await mem.service.list(mem.gardenId, mem.viewerId, '2026-08-17');
    expect(list.myRole).toBe('viewer');
  });

  it('non-member gets garden not found', async () => {
    const mem = createReminderMemory();
    await expect(
      mem.service.list(mem.gardenId, mem.strangerId, '2026-08-17'),
    ).rejects.toMatchObject({
      message: 'Garden not found',
    });
  });

  it('empty plantings returns empty items', async () => {
    const mem = createReminderMemory();
    const list = await mem.service.list(mem.gardenId, mem.ownerId, '2026-08-17');
    expect(list.items).toEqual([]);
  });

  it('deprecated variety still labeled', async () => {
    const mem = createReminderMemory();
    mem.addPlanting({
      id: 'maple-1',
      plantId: 'plant-maple',
      plantedOn: '2026-01-01',
    });
    const list = await mem.service.list(mem.gardenId, mem.ownerId, '2026-06-01');
    expect(list.items[0]?.status).toBe('deprecated');
  });

  it('viewer cannot complete or dismiss', async () => {
    const mem = createReminderMemory();
    const planting = mem.addPlanting({
      id: 'p1',
      plantId: 'plant-tomato',
      plantedOn: '2026-01-01',
    });
    await expect(
      mem.service.complete(mem.gardenId, mem.viewerId, {
        plantingId: planting.id,
        kind: 'harvest',
        dueOn: '2026-03-02',
      }),
    ).rejects.toMatchObject({ message: 'Viewers cannot update reminders' });
  });

  it('non-member cannot mutate', async () => {
    const mem = createReminderMemory();
    const planting = mem.addPlanting({
      id: 'p1',
      plantId: 'plant-tomato',
      plantedOn: '2026-01-01',
    });
    await expect(
      mem.service.complete(mem.gardenId, mem.strangerId, {
        plantingId: planting.id,
        kind: 'harvest',
        dueOn: '2026-03-02',
      }),
    ).rejects.toMatchObject({ message: 'Garden not found' });
  });

  it('planting in other garden is not found', async () => {
    const mem = createReminderMemory();
    const other = mem.addPlanting({
      id: 'other-p',
      gardenId: mem.otherGardenId,
      plantId: 'plant-tomato',
      plantedOn: '2026-01-01',
    });
    await expect(
      mem.service.complete(mem.gardenId, mem.ownerId, {
        plantingId: other.id,
        kind: 'harvest',
        dueOn: '2026-03-02',
      }),
    ).rejects.toMatchObject({ message: 'Planting not found' });
  });

  it('harvest complete does not change planting dates', async () => {
    const mem = createReminderMemory();
    const planting = mem.addPlanting({
      id: 'p1',
      plantId: 'plant-tomato',
      plantedOn: '2026-01-01',
      harvestedOn: null,
    });
    await mem.service.complete(mem.gardenId, mem.ownerId, {
      plantingId: planting.id,
      kind: 'harvest',
      dueOn: '2026-03-02',
    });
    expect(mem.getPlanting(mem.gardenId, planting.id)?.harvestedOn).toBeNull();
  });

  it('last upsert wins on same occurrence key', async () => {
    const mem = createReminderMemory();
    const planting = mem.addPlanting({
      id: 'p1',
      plantId: 'plant-tomato',
      plantedOn: '2026-01-01',
    });
    await mem.service.complete(mem.gardenId, mem.ownerId, {
      plantingId: planting.id,
      kind: 'harvest',
      dueOn: '2026-03-02',
    });
    await mem.service.dismiss(mem.gardenId, mem.ownerId, {
      plantingId: planting.id,
      kind: 'harvest',
      dueOn: '2026-03-02',
    });
    expect(mem.getEvent(planting.id, 'harvest', '2026-03-02')?.action).toBe('dismissed');
  });

  it('complete on deprecated variety succeeds', async () => {
    const mem = createReminderMemory();
    const planting = mem.addPlanting({
      id: 'maple-1',
      plantId: 'plant-maple',
      plantedOn: '2026-01-01',
    });
    await mem.service.complete(mem.gardenId, mem.ownerId, {
      plantingId: planting.id,
      kind: 'harvest',
      dueOn: '2027-01-01',
    });
    const list = await mem.service.list(mem.gardenId, mem.ownerId, '2026-06-01');
    expect(list.items.some((i) => i.kind === 'harvest')).toBe(false);
  });

  it('list after planting delete omits reminders', async () => {
    const mem = createReminderMemory();
    const planting = mem.addPlanting({
      id: 'p1',
      plantId: 'plant-tomato',
      plantedOn: '2026-01-01',
    });
    let list = await mem.service.list(mem.gardenId, mem.ownerId, '2026-08-17');
    expect(list.items.some((i) => i.plantingId === planting.id)).toBe(true);
    mem.deletePlanting(mem.gardenId, planting.id);
    list = await mem.service.list(mem.gardenId, mem.ownerId, '2026-08-17');
    expect(list.items.some((i) => i.plantingId === planting.id)).toBe(false);
  });
});

describe('CareReminderService weather', () => {
  const row = {
    id: 'p1',
    plantId: 'tomato',
    commonName: 'Tomato',
    species: 'Solanum lycopersicum',
    cultivar: null,
    plantType: 'vegetable',
    status: 'active',
    plantedOn: '2026-06-01',
    harvestedOn: null,
    daysToMaturity: null,
    waterIntervalDays: 3,
    fertilizeIntervalDays: null,
    bedId: 'b1',
    bedName: 'North',
    life: 'annual',
    bedSun: 'full',
    bedMulch: 'none',
    kcInitial: 1,
    kcMid: 1,
    kcEnd: 1,
    stageDaysInitial: null,
    stageDaysDevelopment: null,
    stageDaysMid: null,
    stageDaysLate: null,
  };
  const days: Record<string, { et0Mm: number; rainMm: number }> = {};
  for (let d = 1; d <= 14; d++) {
    days[`2026-06-${String(d).padStart(2, '0')}`] = { et0Mm: 5, rainMm: d === 8 ? 4 : 0 };
  }
  const service = (weather: () => Promise<typeof days | null>, planting: typeof row = row) =>
    new CareReminderService({
      memberships: { get: async () => ({ role: 'owner' }) },
      plantings: {
        listAllForReminders: async () => [planting],
        getInGarden: async () => ({ id: 'p1' }),
      },
      events: { listForGarden: async () => [], upsert: async () => undefined },
      weather,
      scouting: noScouting,
    });

  it('waters by the water balance and covers a rainy due day', async () => {
    const listed = await service(async () => days).list('g', 'u', '2026-06-03');
    expect(listed.outlookOn).toBe('2026-06-03');
    // 5 mm a day: 25 mm on 6 June.
    expect(listed.items).toEqual([
      expect.objectContaining({
        kind: 'water',
        dueOn: '2026-06-06',
        deficitMm: 25,
        required: true,
      }),
    ]);
  });

  it("waters a tree by its rootstock class's coefficients", async () => {
    const tree = {
      ...row,
      life: 'tree',
      rootstockCropCoefficients: { dwarf: { initial: 2, mid: 2, end: 2 } },
    };
    const due = async (rootstock: string | null) =>
      (
        await service(async () => days, { ...tree, rootstock } as typeof row).list(
          'g',
          'u',
          '2026-06-03',
        )
      ).items[0]?.dueOn;
    // Twice the crop's Kc dries the bed twice as fast.
    expect((await due('Dwarf'))! < (await due(null))!).toBe(true);
    expect(await due('Standard')).toBe(await due(null));
  });

  it('falls back to the fixed interval when the weather cannot be read', async () => {
    for (const weather of [async () => null, async () => Promise.reject(new Error('down'))]) {
      const listed = await service(weather).list('g', 'u', '2026-06-03');
      expect(listed.outlookOn).toBeNull();
      expect(listed.items[0]).toMatchObject({ kind: 'water', intervalDays: 3 });
    }
  });
});

describe('CareReminderService scouting', () => {
  const row = {
    id: 'p1',
    plantId: 'tomato',
    cropId: 'tomato',
    commonName: 'Tomato',
    species: 'Solanum lycopersicum',
    cultivar: null,
    plantType: 'vegetable',
    status: 'active',
    plantedOn: '2026-06-01',
    harvestedOn: null,
    daysToMaturity: null,
    waterIntervalDays: null,
    fertilizeIntervalDays: null,
    bedId: 'b1',
    bedName: 'North',
  };
  const none = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };
  const aphids = {
    id: 'aphids',
    name: 'Aphids',
    aliases: [],
    scientificName: null,
    kind: 'insect' as const,
    crops: ['tomato'],
    signs: 'Curled leaves.',
    scoutStages: ['seedling' as const],
    controls: none,
    occursIn: null,
    regions: [],
  };
  function setup(role = 'owner') {
    const scouts = new Map<string, string>();
    const ignored = new Set<string>();
    const asked: string[][] = [];
    const service = new CareReminderService({
      memberships: { get: async () => ({ role }) },
      plantings: { listAllForReminders: async () => [row], getInGarden: async () => null },
      events: { listForGarden: async () => [], upsert: async () => undefined },
      weather: async () => null,
      scouting: {
        pests: async (crops) => {
          asked.push(crops);
          return [aphids];
        },
        country: async () => 'US',
        bedInGarden: async (_g, bed) => bed === 'b1',
        listForGarden: async () =>
          [...scouts.keys()].map((occurrenceOn) => ({ bedId: 'b1', occurrenceOn })),
        upsert: async (_bed, on, action) => void scouts.set(on, action),
        remove: async (_bed, on) => void scouts.delete(on),
        ignored: async () => [...ignored],
        ignore: async (_g, pest) => void ignored.add(pest),
        restore: async (_g, pest) => void ignored.delete(pest),
        names: async (ids) => (ids.includes('aphids') ? [{ id: 'aphids', name: 'Aphids' }] : []),
      },
    });
    return { service, scouts, asked, ignored };
  }

  it('lists a weekly Scout task for each bed with pests to look for', async () => {
    const { service, asked } = setup();
    const listed = await service.list('g', 'u', '2026-06-03');
    expect(asked).toEqual([['tomato']]);
    expect(listed.items).toEqual([
      expect.objectContaining({
        kind: 'scout',
        plantingId: 'b1',
        bedName: 'North',
        pests: [{ id: 'aphids', name: 'Aphids' }],
        dueOn: '2026-06-01',
      }),
    ]);
  });

  it('leaves out a pest marked not a problem here, until it is named again', async () => {
    const { service, ignored } = setup();
    await service.ignorePest('g', 'u', 'aphids');
    expect(ignored.has('aphids')).toBe(true);
    let listed = await service.list('g', 'u', '2026-06-03');
    expect(listed.items).toEqual([]);
    expect(listed.ignoredPests).toEqual([{ id: 'aphids', name: 'Aphids' }]);
    await service.ignorePest('g', 'u', 'aphids', true);
    listed = await service.list('g', 'u', '2026-06-03');
    expect(listed.items).toHaveLength(1);
    expect(listed.ignoredPests).toEqual([]);
  });

  it('marks only a pest the catalog has, and only for a member who may edit', async () => {
    await expect(setup().service.ignorePest('g', 'u', 'dragons')).rejects.toThrow('Pest not found');
    await expect(setup('viewer').service.ignorePest('g', 'u', 'aphids')).rejects.toThrow();
  });

  it('records the bed’s scouting done, dismissed, and undone', async () => {
    const { service, scouts } = setup();
    await service.complete('g', 'u', { plantingId: 'b1', kind: 'scout', dueOn: '2026-06-01' });
    expect(scouts.get('2026-06-01')).toBe('completed');
    expect((await service.list('g', 'u', '2026-06-03')).items[0]?.dueOn).toBe('2026-06-08');
    await service.dismiss('g', 'u', { plantingId: 'b1', kind: 'scout', dueOn: '2026-06-08' });
    expect(scouts.get('2026-06-08')).toBe('dismissed');
    await service.undo('g', 'u', { plantingId: 'b1', kind: 'scout', dueOn: '2026-06-08' });
    expect(scouts.has('2026-06-08')).toBe(false);
  });

  it('refuses a bed in another property, and a viewer', async () => {
    const { service } = setup();
    await expect(
      service.complete('g', 'u', { plantingId: 'b2', kind: 'scout', dueOn: '2026-06-01' }),
    ).rejects.toThrow();
    await expect(
      service.undo('g', 'u', { plantingId: 'b2', kind: 'scout', dueOn: '2026-06-01' }),
    ).rejects.toThrow();
    await expect(
      setup('viewer').service.complete('g', 'u', {
        plantingId: 'b1',
        kind: 'scout',
        dueOn: '2026-06-01',
      }),
    ).rejects.toThrow();
  });

  it('asks for no pests when no planting is in a bed', async () => {
    const asked: string[][] = [];
    const service = new CareReminderService({
      memberships: { get: async () => ({ role: 'owner' }) },
      plantings: {
        listAllForReminders: async () => [{ ...row, bedId: null }],
        getInGarden: async () => null,
      },
      events: { listForGarden: async () => [], upsert: async () => undefined },
      weather: async () => null,
      scouting: { ...noScouting, pests: async (c) => (asked.push(c), []) },
    });
    expect((await service.list('g', 'u', '2026-06-03')).items).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("labels the tasks of a member's bed with them, and records who did each (#306)", async () => {
    const doneBy: string[] = [];
    const assigned = { ...row, assigneeId: 'u2', assigneeName: 'Ann' };
    const service = new CareReminderService({
      memberships: { get: async () => ({ role: 'owner' }) },
      plantings: {
        listAllForReminders: async () => [assigned],
        getInGarden: async () => ({ id: 'p1' }),
      },
      events: {
        listForGarden: async () => [],
        upsert: async ({ doneBy: by }) => void doneBy.push(by),
      },
      weather: async () => null,
      scouting: {
        ...noScouting,
        pests: async () => [aphids],
        bedInGarden: async () => true,
        upsert: async (_bed, _on, _action, by) => void doneBy.push(by),
      },
    });
    const listed = await service.list('g', 'u', '2026-06-03');
    expect(listed.items).toEqual([
      expect.objectContaining({ kind: 'scout', assignee: { userId: 'u2', name: 'Ann' } }),
    ]);
    await service.complete('g', 'u1', { plantingId: 'b1', kind: 'scout', dueOn: '2026-06-01' });
    await service.dismiss('g', 'u3', { plantingId: 'p1', kind: 'water', dueOn: '2026-06-01' });
    expect(doneBy).toEqual(['u1', 'u3']);
  });

  it('leaves a shared bed’s tasks unlabelled', async () => {
    const { service } = setup();
    const [item] = (await service.list('g', 'u', '2026-06-03')).items;
    expect(item).not.toHaveProperty('assignee');
  });
});

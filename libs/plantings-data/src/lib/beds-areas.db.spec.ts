// Repository integration tests against a real PostgreSQL (PGlite): beds,
// walkways, typed planting areas, and trays. Every
// garden-scoped call must leave other properties' rows alone.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WalkwayRepository } from './walkway-repository';
import { BedRepository } from './bed-repository';
import { PlantingAreaRepository } from './planting-area-repository';
import { TrayRepository } from './tray-repository';
import {
  createTestDb,
  insertProperty,
  insertUser,
  vegetableAreaId,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;
let beds: BedRepository;
let walkways: WalkwayRepository;
let plantingAreas: PlantingAreaRepository;
let trays: TrayRepository;

beforeAll(async () => {
  t = await createTestDb();
  beds = new BedRepository(t.db);
  walkways = new WalkwayRepository(t.db);
  plantingAreas = new PlantingAreaRepository(t.db);
  trays = new TrayRepository(t.db);
});
afterAll(() => t.close());

async function twoGardens() {
  const owner = await insertUser(t.db);
  const mine = await insertProperty(t.db, owner.id);
  const other = await insertProperty(t.db, owner.id);
  return { owner, mine, other };
}

const bedInput = async (gardenId: string, name: string) => ({
  gardenId,
  areaId: await vegetableAreaId(t.db, gardenId),
  name,
  nameNormalized: name.toLowerCase(),
  originXInches: 12,
  originYInches: 24,
  lengthInches: 96,
  widthInches: 48,
});

describe('BedRepository', () => {
  it('inserts with defaults and finds beds by garden and name', async () => {
    const { mine } = await twoGardens();
    const bed = await beds.insert(await bedInput(mine.id, 'North'));
    expect(bed).toMatchObject({ orientation: 0, sun: null, name: 'North' });
    expect((await beds.getById(bed.id))?.id).toBe(bed.id);
    expect((await beds.getInGarden(mine.id, bed.id))?.id).toBe(bed.id);
    expect((await beds.findByNormalizedName(mine.id, 'north'))?.id).toBe(bed.id);
    expect((await beds.listByGarden(mine.id)).map((b) => b.name)).toEqual(['North']);
  });

  it('never reads or changes a bed through another property', async () => {
    const { mine, other } = await twoGardens();
    const bed = await beds.insert(await bedInput(mine.id, 'Guarded'));
    expect(await beds.getInGarden(other.id, bed.id)).toBeNull();
    expect(await beds.findByNormalizedName(other.id, 'guarded')).toBeNull();
    expect(await beds.rename(other.id, bed.id, 'Hacked', 'hacked')).toBeNull();
    expect(await beds.setSite(other.id, bed.id, { sun: 'full' })).toBeNull();
    expect(
      await beds.setGeometry(other.id, bed.id, {
        originXInches: 0,
        originYInches: 0,
        lengthInches: 1,
        widthInches: 1,
        orientation: 90,
      }),
    ).toBeNull();
    expect(await beds.clearGeometry(other.id, bed.id)).toBeNull();
    expect(await beds.delete(other.id, bed.id)).toBe(false);
    expect(await beds.getInGarden(mine.id, bed.id)).toMatchObject({ name: 'Guarded', sun: null });
  });

  it('renames, sets site details, moves, clears geometry, and deletes', async () => {
    const { mine } = await twoGardens();
    const bed = await beds.insert(await bedInput(mine.id, 'Old'));
    expect((await beds.rename(mine.id, bed.id, 'New', 'new'))?.name).toBe('New');
    expect(
      await beds.setSite(mine.id, bed.id, { sun: 'part', site: 'raised', mulch: 'straw' }),
    ).toMatchObject({ sun: 'part', site: 'raised', mulch: 'straw' });
    expect(
      await beds.setGeometry(mine.id, bed.id, {
        originXInches: 1,
        originYInches: 2,
        lengthInches: 30,
        widthInches: 20,
        orientation: 270,
      }),
    ).toMatchObject({ originXInches: 1, lengthInches: 30, orientation: 270 });
    expect(await beds.clearGeometry(mine.id, bed.id)).toMatchObject({
      originXInches: null,
      lengthInches: null,
      orientation: 0,
    });
    expect(await beds.delete(mine.id, bed.id)).toBe(true);
    expect(await beds.getById(bed.id)).toBeNull();
  });

  it('rejects a second bed with the same name in one property', async () => {
    const { mine, other } = await twoGardens();
    await beds.insert(await bedInput(mine.id, 'Same'));
    await expect(beds.insert(await bedInput(mine.id, 'Same'))).rejects.toThrow();
    await expect(beds.insert(await bedInput(other.id, 'Same'))).resolves.toMatchObject({
      name: 'Same',
    });
  });
});

describe('WalkwayRepository', () => {
  it('upserts by id, stays inside its property, and deletes', async () => {
    const { mine, other } = await twoGardens();
    const id = crypto.randomUUID();
    const walkway = {
      id,
      name: 'Path',
      nameNormalized: 'path',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 48,
      widthInches: 24,
    };
    expect(await walkways.upsert(mine.id, walkway)).toMatchObject({ id, name: 'Path' });
    expect(
      await walkways.upsert(mine.id, {
        ...walkway,
        name: 'Walkway',
        nameNormalized: 'walkway',
        lengthInches: 60,
      }),
    ).toMatchObject({ id, name: 'Walkway', lengthInches: 60 });
    expect((await walkways.listByGarden(mine.id)).map((a) => a.name)).toEqual(['Walkway']);
    expect((await walkways.findByNormalizedName(mine.id, 'walkway'))?.id).toBe(id);
    expect(await walkways.getInGarden(other.id, id)).toBeNull();
    expect(await walkways.delete(other.id, id)).toBe(false);
    expect(await walkways.delete(mine.id, id)).toBe(true);
    expect(await walkways.listByGarden(mine.id)).toEqual([]);
  });
});

describe('PlantingAreaRepository and TrayRepository', () => {
  it('ensure reuses the first area of a kind; add numbers further ones', async () => {
    const { mine, other } = await twoGardens();
    expect(await plantingAreas.hasKind(mine.id, 'vegetable')).toBe(false);
    const first = await plantingAreas.ensure(mine.id, 'vegetable');
    expect((await plantingAreas.ensure(mine.id, 'vegetable')).id).toBe(first.id);
    expect(await plantingAreas.hasKind(mine.id, 'vegetable')).toBe(true);
    const second = await plantingAreas.add(mine.id, 'vegetable');
    expect(second.name).toBe(`${first.name} 2`);
    expect((await plantingAreas.listByGarden(mine.id)).length).toBe(2);
    expect((await plantingAreas.getById(first.id))?.kind).toBe('vegetable');
    expect(await plantingAreas.getInGarden(other.id, first.id)).toBeNull();
    expect(await plantingAreas.findByKind(other.id, 'vegetable')).toBeNull();
  });

  it('names a first fruit garden and numbers the next', async () => {
    // Kinds are checked against AREA_KINDS at the API, not by a constraint.
    const { mine } = await twoGardens();
    expect((await plantingAreas.ensure(mine.id, 'fruit')).name).toBe('Fruit garden');
    expect((await plantingAreas.add(mine.id, 'fruit')).name).toBe('Fruit garden 2');
  });

  it('renames, finds by name, and deletes an area only in its own property', async () => {
    const { mine, other } = await twoGardens();
    const veg = await plantingAreas.ensure(mine.id, 'vegetable');
    const renamed = await plantingAreas.rename(mine.id, veg.id, '  Kitchen garden ');
    expect(renamed).toMatchObject({ name: 'Kitchen garden', nameNormalized: 'kitchen garden' });
    expect((await plantingAreas.findByName(mine.id, 'KITCHEN garden'))?.id).toBe(veg.id);
    expect(await plantingAreas.findByName(other.id, 'Kitchen garden')).toBeNull();
    expect(await plantingAreas.rename(other.id, veg.id, 'Stolen')).toBeNull();
    expect(await plantingAreas.delete(other.id, veg.id)).toBe(false);
    expect(await plantingAreas.delete(mine.id, veg.id)).toBe(true);
    expect(await plantingAreas.getById(veg.id)).toBeNull();
  });

  it('moves a bed to another area with its new station', async () => {
    const { mine, other } = await twoGardens();
    const veg = await plantingAreas.ensure(mine.id, 'vegetable');
    const orchard = await plantingAreas.ensure(mine.id, 'fruit');
    const bed = await beds.insert({ ...(await bedInput(mine.id, 'North')), areaId: veg.id });
    expect(await beds.setArea(other.id, bed.id, orchard.id, 'tree')).toBeNull();
    expect(await beds.setArea(mine.id, bed.id, orchard.id, 'tree')).toMatchObject({
      areaId: orchard.id,
      station: 'tree',
    });
  });

  it('opening a tray by an existing name returns that tray', async () => {
    const { mine, other } = await twoGardens();
    const greenhouse = await plantingAreas.ensure(mine.id, 'greenhouse');
    const tray = await trays.open(mine.id, greenhouse.id, '  Seed tray A ');
    expect(tray.name).toBe('Seed tray A');
    expect((await trays.open(mine.id, greenhouse.id, 'seed tray a')).id).toBe(tray.id);
    expect((await trays.listByGarden(mine.id)).map((x) => x.id)).toEqual([tray.id]);
    expect((await trays.getInGarden(mine.id, tray.id))?.id).toBe(tray.id);
    expect(await trays.getInGarden(other.id, tray.id)).toBeNull();
  });
});

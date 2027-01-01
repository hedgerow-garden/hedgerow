// Repository integration tests against a real PostgreSQL (PGlite): who can see
// which property, sharing, ownership transfer, and deletion.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GardenMembershipRepository } from './garden-membership-repository';
import { GardenRepository } from './garden-repository';
import { gardenBeds } from '@hedgerow/database';
import {
  createTestDb,
  gardenInput,
  insertBed,
  insertPlant,
  insertPlanting,
  insertUser,
  vegetableAreaId,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;
let gardens: GardenRepository;
let members: GardenMembershipRepository;

beforeAll(async () => {
  t = await createTestDb();
  gardens = new GardenRepository(t.db);
  members = new GardenMembershipRepository(t.db);
});
afterAll(() => t.close());

/** A new property for a test that needs one; its name is never one the owner has. */
async function createOwned(input: Parameters<GardenRepository['createOwned']>[0]) {
  const garden = await gardens.createOwned(input);
  if (!garden) throw new Error(`The owner already has a property named ${input.name}`);
  return garden;
}

describe('GardenRepository and GardenMembershipRepository', () => {
  it('creating a property makes its creator the owner', async () => {
    const owner = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id, 'Backyard'));
    expect(garden.ownerId).toBe(owner.id);
    expect((await members.get(garden.id, owner.id))?.role).toBe('owner');
    expect(await gardens.getById(garden.id)).toMatchObject({ name: 'Backyard' });
  });

  it('lists only properties the user belongs to, with their role, sorted and paged', async () => {
    const alice = await insertUser(t.db);
    const bob = await insertUser(t.db);
    const a1 = await createOwned(gardenInput(alice.id, 'B plot'));
    await createOwned(gardenInput(alice.id, 'A plot'));
    const bobs = await createOwned(gardenInput(bob.id, 'Bob only'));
    await members.insert(a1.id, bob.id, 'viewer');

    const aliceList = await gardens.listForUser(alice.id, 1, 20);
    expect(aliceList.items.map((g) => g.name)).toEqual(['A plot', 'B plot']);
    expect(aliceList.items.every((g) => g.myRole === 'owner')).toBe(true);
    expect(aliceList.totalCount).toBe(2);

    const bobList = await gardens.listForUser(bob.id, 1, 20);
    expect(bobList.items.map((g) => [g.name, g.myRole])).toEqual([
      ['B plot', 'viewer'],
      ['Bob only', 'owner'],
    ]);
    expect(bobList.items.some((g) => g.id === bobs.id)).toBe(true);

    const page2 = await gardens.listForUser(alice.id, 2, 1);
    expect(page2.items.map((g) => g.name)).toEqual(['B plot']);
    expect(page2.totalCount).toBe(2);
  });

  it('a stranger sees nothing and has no membership', async () => {
    const owner = await insertUser(t.db);
    const stranger = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id));
    expect((await gardens.listForUser(stranger.id, 1, 20)).items).toEqual([]);
    expect(await members.get(garden.id, stranger.id)).toBeNull();
  });

  it('finds an owner’s property by normalized name, optionally excluding one', async () => {
    const owner = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id, 'Front Yard'));
    expect((await gardens.findOwnedByNormalizedName(owner.id, 'front yard'))?.id).toBe(garden.id);
    expect(await gardens.findOwnedByNormalizedName(owner.id, 'front yard', garden.id)).toBeNull();
    const other = await insertUser(t.db);
    expect(await gardens.findOwnedByNormalizedName(other.id, 'front yard')).toBeNull();
  });

  it('the database refuses a second property by the same name for one owner, without an error (#585)', async () => {
    const owner = await insertUser(t.db);
    await createOwned(gardenInput(owner.id, 'Dup'));
    expect(await gardens.createOwned(gardenInput(owner.id, 'Dup'))).toBeNull();
    expect(await gardens.listForUser(owner.id, 1, 20)).toMatchObject({ totalCount: 1 });
  });

  it('adding a member twice adds them once, without an error (#585)', async () => {
    const owner = await insertUser(t.db);
    const friend = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id));
    expect(await members.insert(garden.id, friend.id, 'viewer')).toBe(true);
    expect(await members.insert(garden.id, friend.id, 'collaborator')).toBe(false);
    expect(await members.get(garden.id, friend.id)).toMatchObject({ role: 'viewer' });
  });

  it('counts beds and placed plantings per property', async () => {
    const owner = await insertUser(t.db);
    const g1 = await createOwned(gardenInput(owner.id));
    const g2 = await createOwned(gardenInput(owner.id));
    const one = await insertBed(t.db, g1.id, {
      name: 'One',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 96,
      widthInches: 48,
    });
    await insertBed(t.db, g1.id, {
      name: 'Turned',
      originXInches: 120,
      originYInches: 12,
      lengthInches: 96,
      widthInches: 36,
      orientation: 90,
    });
    // A bed from before beds had a size; the repository no longer makes one.
    await t.db.insert(gardenBeds).values({
      gardenId: g1.id,
      areaId: await vegetableAreaId(t.db, g1.id),
      name: 'No size',
      nameNormalized: 'no size',
    });
    const plant = await insertPlant(t.db);
    // Only a planting with a bed and a spot in it is a placement.
    await insertPlanting(t.db, { gardenId: g1.id, plantId: plant.id, bedId: one.id });
    await insertPlanting(t.db, {
      gardenId: g1.id,
      plantId: plant.id,
      bedId: one.id,
      layoutXInches: 12,
      layoutYInches: 6,
    });
    const counts = await gardens.countsForGardenIds([g1.id, g2.id]);
    // Every bed counts; only sized ones have an outline, turned as drawn.
    const first = counts.get(g1.id)!;
    expect(first).toMatchObject({ bedCount: 3, placementCount: 1 });
    expect(first.beds).toHaveLength(2);
    expect(first.beds).toEqual(
      expect.arrayContaining([
        { x: 0, y: 0, w: 96, h: 48 },
        { x: 120, y: 12, w: 36, h: 96 },
      ]),
    );
    expect(counts.get(g2.id)).toEqual({ bedCount: 0, placementCount: 0, beds: [] });
    expect((await gardens.countsForGardenIds([])).size).toBe(0);
  });

  it('transfers ownership: old owner becomes a collaborator', async () => {
    const owner = await insertUser(t.db);
    const helper = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id));
    await members.insert(garden.id, helper.id, 'collaborator');
    const moved = await gardens.transferOwner(garden.id, owner.id, helper.id);
    expect(moved?.ownerId).toBe(helper.id);
    expect((await members.get(garden.id, helper.id))?.role).toBe('owner');
    expect((await members.get(garden.id, owner.id))?.role).toBe('collaborator');
  });

  it('allows only one owner per property', async () => {
    const owner = await insertUser(t.db);
    const other = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id));
    await expect(members.insert(garden.id, other.id, 'owner')).rejects.toThrow();
  });

  it('updates fields and deleting a property removes its memberships and beds', async () => {
    const owner = await insertUser(t.db);
    const helper = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id));
    await members.insert(garden.id, helper.id, 'viewer');
    await insertBed(t.db, garden.id, {
      name: 'Gone',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 10,
      widthInches: 10,
    });
    expect((await gardens.update(garden.id, { notes: 'sunny', hardinessZone: 6 }))?.notes).toBe(
      'sunny',
    );
    await gardens.hardDelete(garden.id);
    expect(await gardens.getById(garden.id)).toBeNull();
    expect(await members.get(garden.id, helper.id)).toBeNull();
    expect(await t.db.select().from(gardenBeds).where(eq(gardenBeds.gardenId, garden.id))).toEqual(
      [],
    );
    expect(await gardens.update(garden.id, { notes: 'x' })).toBeNull();
  });

  it('finds pinned properties with no country, and saves one (#343)', async () => {
    const owner = await insertUser(t.db);
    const pin = { latitude: -41.3, longitude: 174.8 };
    const place = { ...pin, formattedAddress: 'Wellington', placeId: 'osm:1' };
    const old = await createOwned({
      ...gardenInput(owner.id),
      ...place,
      countryCode: null,
    });
    const known = await createOwned({
      ...gardenInput(owner.id),
      ...place,
      countryCode: 'NZ',
    });
    const unpinned = await createOwned(gardenInput(owner.id));
    const mine = new Set([old.id, known.id, unpinned.id]);
    const found = (await gardens.pinnedWithoutCountry()).filter((p) => mine.has(p.id));
    expect(found).toEqual([{ id: old.id, ...pin }]);
    await gardens.setCountry(old.id, 'NZ');
    expect((await gardens.getById(old.id))?.countryCode).toBe('NZ');
    expect((await gardens.pinnedWithoutCountry()).some((p) => p.id === old.id)).toBe(false);
  });

  it('does not ask again about a pin that names no country, until the pin moves', async () => {
    const owner = await insertUser(t.db);
    const place = { latitude: -30, longitude: -120, formattedAddress: 'Pacific', placeId: 'osm:2' };
    const sea = await createOwned({
      ...gardenInput(owner.id),
      ...place,
      countryCode: null,
    });
    await gardens.markNoCountry(sea.id);
    expect((await gardens.pinnedWithoutCountry()).some((p) => p.id === sea.id)).toBe(false);
    await gardens.update(sea.id, { latitude: place.latitude + 1 });
    expect((await gardens.pinnedWithoutCountry()).some((p) => p.id === sea.id)).toBe(true);
  });

  it('manages members: list, change role, remove, and look up users by email', async () => {
    const owner = await insertUser(t.db, 'owner-members@example.com');
    const friend = await insertUser(t.db, 'friend-members@example.com');
    const garden = await createOwned(gardenInput(owner.id));
    await members.insert(garden.id, friend.id, 'viewer');
    expect((await members.listMembers(garden.id)).map((m) => [m.email, m.role])).toEqual([
      ['friend-members@example.com', 'viewer'],
      ['owner-members@example.com', 'owner'],
    ]);
    expect((await members.updateRole(garden.id, friend.id, 'collaborator'))?.role).toBe(
      'collaborator',
    );
    await members.delete(garden.id, friend.id);
    expect(await members.get(garden.id, friend.id)).toBeNull();
    expect(await members.updateRole(garden.id, friend.id, 'viewer')).toBeNull();
    expect((await members.findUserByEmail('  Friend-Members@Example.com '))?.id).toBe(friend.id);
    expect(await members.findUserByEmail('nobody@example.com')).toBeNull();
  });

  it('gives a removed member’s beds back to the household, in that property only (#306)', async () => {
    const owner = await insertUser(t.db);
    const friend = await insertUser(t.db);
    const garden = await createOwned(gardenInput(owner.id));
    const other = await createOwned(gardenInput(owner.id));
    await members.insert(garden.id, friend.id, 'collaborator');
    await members.insert(other.id, friend.id, 'collaborator');
    const mine = await insertBed(t.db, garden.id, { assigneeId: friend.id });
    const kept = await insertBed(t.db, other.id, { assigneeId: friend.id });
    await members.delete(garden.id, friend.id);
    const assignee = async (id: string) =>
      (await t.db.select().from(gardenBeds).where(eq(gardenBeds.id, id)))[0]?.assigneeId;
    expect(await assignee(mine.id)).toBeNull();
    expect(await assignee(kept.id)).toBe(friend.id);
  });

  it('lists the hardiness zones of a member’s properties', async () => {
    const owner = await insertUser(t.db);
    await createOwned({ ...gardenInput(owner.id), hardinessZone: 5 });
    await createOwned({ ...gardenInput(owner.id), hardinessZone: 5 });
    await createOwned(gardenInput(owner.id));
    expect(await gardens.zonesForUser(owner.id)).toEqual([5]);
  });

  it('lists the country and zone of each property a member belongs to', async () => {
    const owner = await insertUser(t.db);
    await createOwned({ ...gardenInput(owner.id), countryCode: 'US', hardinessZone: 5 });
    await createOwned({ ...gardenInput(owner.id), countryCode: 'US', hardinessZone: 5 });
    await createOwned(gardenInput(owner.id));
    expect(
      (await gardens.placesForUser(owner.id)).sort((a, b) => (a.zone ?? 0) - (b.zone ?? 0)),
    ).toEqual([
      { country: null, zone: null },
      { country: 'US', zone: 5 },
    ]);
    expect(await gardens.placesForUser((await insertUser(t.db)).id)).toEqual([]);
  });
});

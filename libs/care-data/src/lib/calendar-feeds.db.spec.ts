import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CalendarFeedRepository } from './calendar-feed-repository';
import { gardenMemberships, gardens, users } from '@hedgerow/database';
import {
  createTestDb,
  insertGarden,
  insertMembership,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;
let feeds: CalendarFeedRepository;
beforeAll(async () => {
  t = await createTestDb();
  feeds = new CalendarFeedRepository(t.db);
});
afterAll(() => t.close());

const hash = () => crypto.randomUUID().replaceAll('-', '');

describe('CalendarFeedRepository (ADR 0055)', () => {
  it('keeps one link per member and property; a new one replaces the old', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertGarden(t.db, owner.id);
    await insertMembership(t.db, garden.id, owner.id, 'owner');
    expect(await feeds.madeAt(owner.id, garden.id)).toBeNull();

    const first = hash();
    await feeds.save(owner.id, garden.id, first);
    expect(await feeds.madeAt(owner.id, garden.id)).toBeInstanceOf(Date);
    expect(await feeds.resolve(first)).toEqual({
      userId: owner.id,
      gardenId: garden.id,
      timeZone: null,
    });

    const second = hash();
    await feeds.save(owner.id, garden.id, second);
    expect(await feeds.resolve(first)).toBeNull();
    expect(await feeds.resolve(second)).toEqual({
      userId: owner.id,
      gardenId: garden.id,
      timeZone: null,
    });

    await t.db.update(users).set({ timeZone: 'Europe/Berlin' }).where(eq(users.id, owner.id));
    expect((await feeds.resolve(second))?.timeZone).toBe('Europe/Berlin');

    await feeds.remove(owner.id, garden.id);
    expect(await feeds.resolve(second)).toBeNull();
    expect(await feeds.madeAt(owner.id, garden.id)).toBeNull();
  });

  it('stops a link when its member leaves, and drops it with the property', async () => {
    const owner = await insertUser(t.db);
    const friend = await insertUser(t.db);
    const garden = await insertGarden(t.db, owner.id);
    await insertMembership(t.db, garden.id, owner.id, 'owner');
    await insertMembership(t.db, garden.id, friend.id, 'viewer');
    const friendLink = hash();
    const ownerLink = hash();
    await feeds.save(friend.id, garden.id, friendLink);
    await feeds.save(owner.id, garden.id, ownerLink);

    await t.db
      .delete(gardenMemberships)
      .where(
        and(eq(gardenMemberships.gardenId, garden.id), eq(gardenMemberships.userId, friend.id)),
      );
    expect(await feeds.resolve(friendLink)).toBeNull();

    await t.db.delete(gardens).where(eq(gardens.id, garden.id));
    expect(await feeds.madeAt(owner.id, garden.id)).toBeNull();
  });
});

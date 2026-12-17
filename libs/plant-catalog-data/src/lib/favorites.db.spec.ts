// Repository integration tests against a real PostgreSQL (PGlite): a
// household member's favorite plants.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FavoriteRepository } from './favorite-repository';
import { createTestDb, insertPlant, insertUser, type TestDb } from '@hedgerow/database/testing';

let t: TestDb;
let favorites: FavoriteRepository;

beforeAll(async () => {
  t = await createTestDb();
  favorites = new FavoriteRepository(t.db);
});
afterAll(() => t.close());

describe('FavoriteRepository', () => {
  it('adds once, keeps the latest client mutation id, lists, and removes', async () => {
    const user = await insertUser(t.db);
    const someoneElse = await insertUser(t.db);
    const tomato = await insertPlant(t.db, 'Fav Tomato');
    const basil = await insertPlant(t.db, 'Fav Basil');

    const added = await favorites.add(user.id, tomato.id);
    expect((await favorites.add(user.id, tomato.id))?.id).toBe(added?.id);
    expect((await favorites.add(user.id, tomato.id, 'm-2'))?.clientMutationId).toBe('m-2');
    await favorites.add(user.id, basil.id);

    expect(await favorites.isFavorite(user.id, tomato.id)).toBe(true);
    expect(await favorites.isFavorite(someoneElse.id, tomato.id)).toBe(false);
    const list = await favorites.listForUser(user.id, 1, 20);
    expect(list.totalCount).toBe(2);
    expect((await favorites.listForUser(someoneElse.id, 1, 20)).totalCount).toBe(0);

    await favorites.remove(user.id, tomato.id);
    expect(await favorites.isFavorite(user.id, tomato.id)).toBe(false);
  });
});

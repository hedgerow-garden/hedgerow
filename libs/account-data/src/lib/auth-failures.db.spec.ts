import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '@hedgerow/database/testing';
import { AuthFailureRepository } from './auth-failure-repository';

let t: TestDb;
let failures: AuthFailureRepository;
beforeAll(async () => {
  t = await createTestDb();
  failures = new AuthFailureRepository(t.db);
});
afterAll(async () => {
  await t.close();
});

const key = () => crypto.randomUUID().replaceAll('-', '');
const at = (minute: number) => new Date(Date.UTC(2026, 5, 1, 12, minute));

describe('AuthFailureRepository', () => {
  it('lists a key’s failures after a time, oldest first, apart from other keys', async () => {
    const mine = key();
    const theirs = key();
    await failures.add(mine, at(5), at(0));
    await failures.add(mine, at(1), at(0));
    await failures.add(theirs, at(2), at(0));
    expect(await failures.since(mine, at(0))).toEqual([at(1), at(5)]);
    expect(await failures.since(mine, at(1))).toEqual([at(5)]);
  });

  it('forgets every key’s failures from before the cut-off when one is added', async () => {
    const old = key();
    const fresh = key();
    await failures.add(old, at(10), at(0));
    await failures.add(fresh, at(30), at(20));
    expect(await failures.since(old, at(0))).toEqual([]);
    expect(await failures.since(fresh, at(0))).toEqual([at(30)]);
  });

  it('clears a key after a success', async () => {
    const mine = key();
    await failures.add(mine, at(40), at(0));
    await failures.clear(mine);
    expect(await failures.since(mine, at(0))).toEqual([]);
  });
});

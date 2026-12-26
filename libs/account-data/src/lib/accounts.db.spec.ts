import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { gardenMemberships, transactionOn } from '@hedgerow/database';
import { createTestDb, insertGarden, insertUser, type TestDb } from '@hedgerow/database/testing';
import { AccountRepository } from './account-repository';
import { PasswordResetRepository } from './password-reset-repository';
import { SessionRepository } from './session-repository';

let t: TestDb;
let accounts: AccountRepository;
let sessions: SessionRepository;
let resets: PasswordResetRepository;
beforeAll(async () => {
  t = await createTestDb();
  accounts = new AccountRepository(t.db);
  sessions = new SessionRepository(t.db);
  resets = new PasswordResetRepository(t.db);
});
afterAll(() => t.close());

const email = () => `${crypto.randomUUID()}@example.com`;
const hash = () => crypto.randomUUID().replaceAll('-', '');
const HOUR = 60 * 60 * 1000;

async function newAccount(address = email()) {
  const account = await accounts.create({
    email: address,
    passwordHash: 'hash',
    displayName: null,
    role: 'user',
  });
  return account!;
}

describe('AccountRepository', () => {
  it('creates an account with imperial units, and refuses a second one by the same email', async () => {
    const address = email();
    const account = await newAccount(address);
    expect(account).toMatchObject({
      email: address,
      role: 'user',
      units: 'imperial',
      showConventional: false,
    });
    expect(account).not.toHaveProperty('passwordHash');
    expect(
      await accounts.create({ email: address, passwordHash: 'x', displayName: null, role: 'user' }),
    ).toBeNull();
    expect(await accounts.findByEmail(address)).toMatchObject({
      id: account.id,
      passwordHash: 'hash',
    });
  });

  it('rethrows a failure other than a taken email', async () => {
    const failing = new AccountRepository({
      insert: () => ({
        values: () => ({ returning: () => Promise.reject(new Error('connection lost')) }),
      }),
    } as never);
    await expect(
      failing.create({ email: email(), passwordHash: 'x', displayName: null, role: 'user' }),
    ).rejects.toThrow('connection lost');
  });

  it('changes a password, role, units, and conventional options, and promotes by email only an account that exists', async () => {
    const account = await newAccount();
    await accounts.setPasswordHash(account.id, 'new-hash');
    await accounts.setUnits(account.id, 'metric');
    await accounts.setRole(account.id, 'admin');
    await accounts.setShowConventional(account.id, true);
    expect(await accounts.passwordHashOf(account.id)).toBe('new-hash');
    expect(await accounts.findByEmail(account.email)).toMatchObject({
      role: 'admin',
      units: 'metric',
      showConventional: true,
    });
    expect(await accounts.setRoleByEmail(email(), 'admin')).toBe(false);
    expect(await accounts.passwordHashOf(crypto.randomUUID())).toBeNull();
  });

  it('names only the properties shared with someone else, and deletes the account with its sessions', async () => {
    const owner = await newAccount();
    const other = await insertUser(t.db);
    const alone = await insertGarden(t.db, owner.id, 'Alone');
    const sharedB = await insertGarden(t.db, owner.id, 'B shared');
    const sharedA = await insertGarden(t.db, owner.id, 'A shared');
    await t.db.insert(gardenMemberships).values([
      { gardenId: alone.id, userId: owner.id, role: 'owner' },
      { gardenId: sharedB.id, userId: owner.id, role: 'owner' },
      { gardenId: sharedB.id, userId: other.id, role: 'viewer' },
      { gardenId: sharedA.id, userId: other.id, role: 'collaborator' },
    ]);
    expect(await accounts.sharedPropertyNames(owner.id)).toEqual(['A shared', 'B shared']);

    const token = hash();
    await sessions.add(owner.id, token, new Date(Date.now() + HOUR));
    await accounts.delete(owner.id);
    expect(await accounts.findByEmail(owner.email)).toBeNull();
    expect(await sessions.accountFor(token, new Date())).toBeNull();
  });
});

describe('SessionRepository', () => {
  it('resolves a session to its account until it expires', async () => {
    const account = await newAccount();
    const token = hash();
    const now = new Date();
    await sessions.add(account.id, token, new Date(now.getTime() + HOUR));
    expect(await sessions.accountFor(token, now)).toEqual({
      id: account.id,
      email: account.email,
      displayName: null,
      role: 'user',
      units: 'imperial',
      showConventional: false,
    });
    expect(await sessions.accountFor(token, new Date(now.getTime() + 2 * HOUR))).toBeNull();
    await sessions.remove(token);
    expect(await sessions.accountFor(token, now)).toBeNull();
  });

  it('signs an account out everywhere, or everywhere but one session', async () => {
    const account = await newAccount();
    const [a, b, c] = [hash(), hash(), hash()];
    const later = new Date(Date.now() + HOUR);
    for (const token of [a, b, c]) await sessions.add(account.id, token, later);
    await sessions.removeForAccount(account.id, a);
    expect(await sessions.accountFor(a, new Date())).not.toBeNull();
    expect(await sessions.accountFor(b, new Date())).toBeNull();
    await sessions.removeForAccount(account.id);
    expect(await sessions.accountFor(a, new Date())).toBeNull();
  });

  it('deletes only the sessions expired at the time given', async () => {
    const account = await newAccount();
    const [old, current] = [hash(), hash()];
    const now = new Date();
    await sessions.add(account.id, old, new Date(now.getTime() - HOUR));
    await sessions.add(account.id, current, new Date(now.getTime() + HOUR));
    await sessions.removeExpired(now);
    expect(await sessions.accountFor(old, new Date(now.getTime() - 2 * HOUR))).toBeNull();
    expect(await sessions.accountFor(current, now)).not.toBeNull();
  });
});

describe('PasswordResetRepository', () => {
  it('keeps one link per account, which works once and only before it expires', async () => {
    const account = await newAccount();
    const now = new Date();
    const [first, second] = [hash(), hash()];
    await resets.replace(account.id, first, new Date(now.getTime() + HOUR));
    await resets.replace(account.id, second, new Date(now.getTime() + HOUR));
    expect(await resets.take(first, now)).toBeNull();
    expect(await resets.take(second, new Date(now.getTime() + 2 * HOUR))).toBeNull();
    expect(await resets.take(second, now)).toBe(account.id);
    expect(await resets.take(second, now)).toBeNull();
  });
});

describe('the account writes in one transaction', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rolls back a password change when signing out the other sessions fails', async () => {
    const account = await newAccount();
    const token = hash();
    await sessions.add(account.id, token, new Date(Date.now() + HOUR));
    const transaction = transactionOn(t.db, (tx) => ({
      accounts: new AccountRepository(tx),
      sessions: new SessionRepository(tx),
    }));
    vi.spyOn(SessionRepository.prototype, 'removeForAccount').mockRejectedValue(
      new Error('lost connection'),
    );
    await expect(
      transaction(async (w) => {
        await w.accounts.setPasswordHash(account.id, 'changed');
        await w.sessions.removeForAccount(account.id);
      }),
    ).rejects.toThrow('lost connection');
    expect(await accounts.passwordHashOf(account.id)).toBe('hash');
  });
});

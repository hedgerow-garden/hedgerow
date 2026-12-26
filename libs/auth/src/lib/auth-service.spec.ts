import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService, EMAIL_TAKEN_MESSAGE, RESET_LINK_MS } from './auth-service';
import type {
  AccountRecord,
  AccountStore,
  AccountWrites,
  PasswordResetStore,
  SessionStore,
} from './ports';

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

/** Accounts, sessions, and reset links in memory, behind auth's ports. */
function memory() {
  const accounts = new Map<string, AccountRecord & { passwordHash: string }>();
  const sessions = new Map<string, { accountId: string; expiresAt: Date }>();
  const resets = new Map<string, { accountId: string; expiresAt: Date }>();
  /** Property names each account owns that someone else also belongs to. */
  const shared = new Map<string, string[]>();
  let seq = 0;
  const record = ({ passwordHash: _, ...account }: AccountRecord & { passwordHash: string }) =>
    account;

  const accountStore: AccountStore = {
    async create(input) {
      if ([...accounts.values()].some((a) => a.email === input.email)) return null;
      const account = { id: `u${++seq}`, units: 'imperial', showConventional: false, ...input };
      accounts.set(account.id, account);
      return record(account);
    },
    async findByEmail(email) {
      return [...accounts.values()].find((a) => a.email === email) ?? null;
    },
    async passwordHashOf(id) {
      return accounts.get(id)?.passwordHash ?? null;
    },
    async setPasswordHash(id, passwordHash) {
      const account = accounts.get(id);
      if (account) account.passwordHash = passwordHash;
    },
    async setRole(id, role) {
      const account = accounts.get(id);
      if (account) account.role = role;
    },
    async setRoleByEmail(email, role) {
      const account = [...accounts.values()].find((a) => a.email === email);
      if (account) account.role = role;
      return Boolean(account);
    },
    async setUnits(id, units) {
      const account = accounts.get(id);
      if (account) account.units = units;
    },
    async setShowConventional(id, show) {
      const account = accounts.get(id);
      if (account) account.showConventional = show;
    },
    async sharedPropertyNames(ownerId) {
      return shared.get(ownerId) ?? [];
    },
    async delete(id) {
      accounts.delete(id);
      for (const [hash, s] of sessions) if (s.accountId === id) sessions.delete(hash);
    },
  };
  const sessionStore: SessionStore = {
    async add(accountId, tokenHash, expiresAt) {
      sessions.set(tokenHash, { accountId, expiresAt });
    },
    async accountFor(tokenHash, now) {
      const session = sessions.get(tokenHash);
      const account = session && session.expiresAt > now ? accounts.get(session.accountId) : null;
      return account ? record(account) : null;
    },
    async remove(tokenHash) {
      sessions.delete(tokenHash);
    },
    async removeForAccount(accountId, keepTokenHash) {
      for (const [hash, s] of sessions) {
        if (s.accountId === accountId && hash !== keepTokenHash) sessions.delete(hash);
      }
    },
    async removeExpired(now) {
      for (const [hash, s] of sessions) if (s.expiresAt < now) sessions.delete(hash);
    },
  };
  const resetStore: PasswordResetStore = {
    async replace(accountId, tokenHash, expiresAt) {
      for (const [hash, r] of resets) if (r.accountId === accountId) resets.delete(hash);
      resets.set(tokenHash, { accountId, expiresAt });
    },
    async take(tokenHash, now) {
      const reset = resets.get(tokenHash);
      resets.delete(tokenHash);
      return reset && reset.expiresAt > now ? reset.accountId : null;
    },
  };
  const writes: AccountWrites = {
    accounts: accountStore,
    sessions: sessionStore,
    resets: resetStore,
  };
  // In memory there is nothing to roll back; the repository tests cover the database.
  const service = new AuthService(accountStore, sessionStore, resetStore, (work) => work(writes));
  return { service, accounts, sessions, resets, shared };
}

describe('AuthService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a member with a trimmed, lower-cased email and imperial units', async () => {
    const { service } = memory();
    expect(await service.register(' A@Example.com ', 'password123', 'A')).toEqual({
      id: 'u1',
      email: 'a@example.com',
      displayName: 'A',
      role: 'user',
      units: 'imperial',
      showConventional: false,
    });
  });

  it('turns a taken email into a CONFLICT a household can read', async () => {
    const { service } = memory();
    await service.register('a@example.com', 'password123');
    await expect(service.register('A@example.com', 'password456')).rejects.toMatchObject({
      code: 'CONFLICT',
      message: EMAIL_TAKEN_MESSAGE,
    });
  });

  it('hashes new passwords at cost 10, and never stores the password', async () => {
    const { service, accounts } = memory();
    const hash = vi.spyOn(bcrypt, 'hash');
    await service.register('a@example.com', 'password123');
    expect(hash).toHaveBeenCalledWith('password123', 10);
    expect(accounts.get('u1')?.passwordHash).not.toContain('password123');
  });

  it('signs in with the right password and resolves the session it makes', async () => {
    const { service, sessions } = memory();
    const user = await service.register('a@example.com', 'password123');
    const signedIn = await service.login('A@example.com', 'password123');
    expect(signedIn?.user).toEqual(user);
    expect(signedIn?.token).toMatch(/^[0-9a-f]{64}$/);
    // Only the token's hash is kept.
    expect(sessions.has(signedIn!.token)).toBe(false);
    expect(await service.resolveSession(signedIn!.token)).toEqual(user);
  });

  it('refuses a wrong password or an unknown email', async () => {
    const { service } = memory();
    await service.register('a@example.com', 'password123');
    expect(await service.login('a@example.com', 'wrong-password')).toBeNull();
    expect(await service.login('nobody@example.com', 'password123')).toBeNull();
  });

  it('checks a password even when no account has the email, so timing does not tell', async () => {
    const { service } = memory();
    const compare = vi.spyOn(bcrypt, 'compare');
    expect(await service.login('nobody@example.com', 'password123')).toBeNull();
    expect(compare).toHaveBeenCalledTimes(1);
    expect(String(compare.mock.calls[0]?.[1])).toMatch(/^\$2[aby]\$10\$/);
  });

  it('clears expired sessions on each sign-in, and a signed-out session resolves to nobody', async () => {
    const { service, sessions } = memory();
    const user = await service.register('a@example.com', 'password123');
    sessions.set('stale', { accountId: user.id, expiresAt: new Date(Date.now() - 1000) });
    const { token } = (await service.login('a@example.com', 'password123'))!;
    expect(sessions.has('stale')).toBe(false);
    await service.logout(token);
    expect(await service.resolveSession(token)).toBeNull();
  });

  it('resolves an expired session to nobody', async () => {
    const { service, sessions } = memory();
    const user = await service.register('a@example.com', 'password123');
    sessions.set(sha256('old'), { accountId: user.id, expiresAt: new Date(Date.now() - 1000) });
    expect(await service.resolveSession('old')).toBeNull();
  });

  it('saves a member’s units', async () => {
    const { service } = memory();
    const user = await service.register('a@example.com', 'password123');
    await service.setUnits(user.id, 'metric');
    const { token } = (await service.login('a@example.com', 'password123'))!;
    expect((await service.resolveSession(token))?.units).toBe('metric');
  });

  it('remembers whether a member shows conventional options (#344)', async () => {
    const { service } = memory();
    const user = await service.register('a@example.com', 'password123');
    await service.setShowConventional(user.id, true);
    const { token } = (await service.login('a@example.com', 'password123'))!;
    expect((await service.resolveSession(token))?.showConventional).toBe(true);
  });

  it('promotes an existing account to admin by email, and creates none for an unknown one', async () => {
    const { service, accounts } = memory();
    await service.register('a@example.com', 'password123');
    expect(await service.promoteToAdmin(' A@Example.com ')).toBe(true);
    expect(accounts.get('u1')?.role).toBe('admin');
    expect(await service.promoteToAdmin('nobody@example.com')).toBe(false);
    expect(accounts.size).toBe(1);
  });

  it('makes the first admin, or promotes the account that already has the email', async () => {
    const { service, accounts } = memory();
    expect(await service.ensureAdmin('admin@example.com', 'password123')).toMatchObject({
      displayName: 'Admin',
      role: 'admin',
    });
    expect(await service.ensureAdmin('admin@example.com', 'password123')).toMatchObject({
      role: 'admin',
    });
    expect(accounts.size).toBe(1);
  });

  describe('changePassword', () => {
    async function twoSessions() {
      const mem = memory();
      await mem.service.register('a@example.com', 'password123');
      const here = (await mem.service.login('a@example.com', 'password123'))!.token;
      const elsewhere = (await mem.service.login('a@example.com', 'password123'))!.token;
      return { ...mem, here, elsewhere };
    }

    it('saves a new password and signs out the other sessions', async () => {
      const { service, here, elsewhere } = await twoSessions();
      expect(await service.changePassword('u1', 'password123', 'new-password-1', here)).toBe(true);
      expect(await service.resolveSession(here)).not.toBeNull();
      expect(await service.resolveSession(elsewhere)).toBeNull();
      expect(await service.login('a@example.com', 'new-password-1')).not.toBeNull();
    });

    it('changes nothing when the current password is wrong', async () => {
      const { service, here, elsewhere } = await twoSessions();
      expect(await service.changePassword('u1', 'wrong', 'new-password-1', here)).toBe(false);
      expect(await service.resolveSession(elsewhere)).not.toBeNull();
      expect(await service.login('a@example.com', 'password123')).not.toBeNull();
    });
  });

  describe('deleteAccount', () => {
    it('deletes the member when no property they own has others in it', async () => {
      const { service, accounts } = memory();
      await service.register('a@example.com', 'password123');
      expect(await service.deleteAccount('u1', 'password123')).toEqual({ deleted: true });
      expect(accounts.size).toBe(0);
    });

    it('names the shared properties and deletes nothing', async () => {
      const { service, accounts, shared } = memory();
      await service.register('a@example.com', 'password123');
      shared.set('u1', ['Allotment', 'Home']);
      expect(await service.deleteAccount('u1', 'password123')).toEqual({
        deleted: false,
        reason: 'shared-properties',
        properties: ['Allotment', 'Home'],
      });
      expect(accounts.size).toBe(1);
    });

    it('refuses a wrong password before looking further', async () => {
      const { service, accounts, shared } = memory();
      await service.register('a@example.com', 'password123');
      const sharedLookup = vi.spyOn(shared, 'get');
      expect(await service.deleteAccount('u1', 'wrong')).toEqual({
        deleted: false,
        reason: 'wrong-password',
      });
      expect(sharedLookup).not.toHaveBeenCalled();
      expect(accounts.size).toBe(1);
    });
  });

  describe('password reset', () => {
    it('makes a link only for a known address, replacing any earlier one', async () => {
      const { service, resets } = memory();
      await service.register('a@example.com', 'password123');
      const first = await service.createPasswordReset(' A@Example.com ');
      const reset = await service.createPasswordReset('a@example.com');
      expect(reset?.email).toBe('a@example.com');
      expect(reset?.token).toMatch(/^[0-9a-f]{64}$/);
      // Only the hash is kept, the earlier link is gone, and it lasts an hour at most.
      expect([...resets.keys()]).toEqual([sha256(reset!.token)]);
      expect(resets.has(sha256(first!.token))).toBe(false);
      const expiresAt = resets.get(sha256(reset!.token))!.expiresAt;
      expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(RESET_LINK_MS);
      expect(await service.createPasswordReset('nobody@example.com')).toBeNull();
    });

    it('sets the new password once and signs out every session', async () => {
      const { service } = memory();
      await service.register('a@example.com', 'password123');
      const { token: session } = (await service.login('a@example.com', 'password123'))!;
      const { token } = (await service.createPasswordReset('a@example.com'))!;
      expect(await service.resetPassword(token, 'new-password-1')).toBe(true);
      expect(await service.resolveSession(session)).toBeNull();
      expect(await service.login('a@example.com', 'new-password-1')).not.toBeNull();
      expect(await service.resetPassword(token, 'new-password-2')).toBe(false);
    });

    it('changes nothing for an unknown or expired link', async () => {
      const { service, resets } = memory();
      await service.register('a@example.com', 'password123');
      resets.set(sha256('expired'), { accountId: 'u1', expiresAt: new Date(Date.now() - 1000) });
      expect(await service.resetPassword('unknown', 'new-password-1')).toBe(false);
      expect(await service.resetPassword('expired', 'new-password-1')).toBe(false);
      expect(await service.login('a@example.com', 'password123')).not.toBeNull();
    });
  });
});

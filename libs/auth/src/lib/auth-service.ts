import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Transaction, Units } from '@hedgerow/shared-types';
import type {
  AccountRecord,
  AccountStore,
  AccountWrites,
  PasswordResetStore,
  SessionStore,
} from './ports';
/**
 * bcrypt's work factor. bcryptjs runs on the API's one thread, so each step up
 * doubles the time every other request waits during a sign-in (cost 12 took
 * 264 ms a hash on a 4-core runner, and timed out the live tests).
 */
const BCRYPT_COST = 10;

/**
 * Compared against when no account has the email, so a sign-in takes as long
 * either way and its timing does not tell which addresses have accounts.
 */
const NO_ACCOUNT_HASH = '$2b$10$MQaMQszb1RvHwnQus9KVJu1hOMjWRztag.nuXAFChjdWCSilRmSw6';

/** Why an account was not deleted, or that it was. */
export type DeleteAccountResult =
  | { deleted: true }
  | { deleted: false; reason: 'wrong-password' }
  | { deleted: false; reason: 'shared-properties'; properties: string[] };

export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
  role: string;
  units: Units;
  /** Pest advice lists conventional products too (ADR 0044). */
  showConventional: boolean;
}

/**
 * Accounts and sessions: sign-up, sign-in, password changes and resets, units,
 * and the first admin. Messages it throws are safe to show.
 */
export class AuthService {
  constructor(
    private readonly accounts: AccountStore,
    private readonly sessions: SessionStore,
    private readonly resets: PasswordResetStore,
    /** Writes that must happen together: all of them or none. */
    private readonly transaction: Transaction<AccountWrites>,
  ) {}

  async register(email: string, password: string, displayName?: string): Promise<AuthUser> {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    // The unique constraint decides, so two sign-ups racing for one email
    // get the same answer as a second sign-up later.
    const account = await this.accounts.create({
      email: normalizeEmail(email),
      passwordHash,
      displayName: displayName ?? null,
      role: 'user',
    });
    if (!account) throw emailTaken();
    return mapUser(account);
  }

  async login(email: string, password: string): Promise<{ user: AuthUser; token: string } | null> {
    const account = await this.accounts.findByEmail(normalizeEmail(email));
    const ok = await bcrypt.compare(password, account?.passwordHash ?? NO_ACCOUNT_HASH);
    if (!account) return null;
    if (!ok) return null;
    const token = randomBytes(32).toString('hex');
    const now = new Date();
    await this.sessions.add(account.id, hashToken(token), new Date(now.getTime() + SESSION_MS));
    // Expired sessions are useless; clearing them on each sign-in keeps the
    // table bounded without a scheduled job.
    await this.sessions.removeExpired(now);
    return { user: mapUser(account), token };
  }

  async logout(token: string): Promise<void> {
    await this.sessions.remove(hashToken(token));
  }

  async resolveSession(token: string): Promise<AuthUser | null> {
    const account = await this.sessions.accountFor(hashToken(token), new Date());
    return account ? mapUser(account) : null;
  }

  /**
   * Give an existing account the admin role. Never creates an account: email
   * addresses are not verified, so promoting at sign-up would let whoever
   * registers the address first become admin.
   *
   * @returns `false` when no account has that email yet.
   */
  async promoteToAdmin(email: string): Promise<boolean> {
    return this.accounts.setRoleByEmail(normalizeEmail(email), 'admin');
  }

  /**
   * Change a member's password after checking the current one, and sign out
   * every other session, so a device someone else may hold loses access.
   *
   * @param keepToken - The session making the change, which stays signed in.
   * @returns `false` when the current password is wrong.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    keepToken: string,
  ): Promise<boolean> {
    if (!(await this.passwordMatches(userId, currentPassword))) return false;
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await this.transaction(async ({ accounts, sessions }) => {
      await accounts.setPasswordHash(userId, passwordHash);
      await sessions.removeForAccount(userId, hashToken(keepToken));
    });
    return true;
  }

  /**
   * Delete a member's account after checking their password. Their sessions,
   * memberships, and the properties only they belong to go with it. Refused
   * while they own a property someone else also belongs to: they hand it over
   * or delete it first, so nobody loses a shared property by surprise.
   */
  async deleteAccount(userId: string, password: string): Promise<DeleteAccountResult> {
    if (!(await this.passwordMatches(userId, password))) {
      return { deleted: false, reason: 'wrong-password' };
    }
    return this.transaction(async ({ accounts }) => {
      const shared = await accounts.sharedPropertyNames(userId);
      if (shared.length) {
        return {
          deleted: false as const,
          reason: 'shared-properties' as const,
          properties: shared,
        };
      }
      await accounts.delete(userId);
      return { deleted: true as const };
    });
  }

  private async passwordMatches(userId: string, password: string): Promise<boolean> {
    const hash = await this.accounts.passwordHashOf(userId);
    return Boolean(hash && (await bcrypt.compare(password, hash)));
  }

  /**
   * A one-time reset link token for the account with this email, valid for
   * {@link RESET_LINK_MS}; any earlier link for it stops working.
   *
   * @returns `null` when no account has the address. Callers must not reveal
   *   that to whoever asked.
   */
  async createPasswordReset(email: string): Promise<{ email: string; token: string } | null> {
    const account = await this.accounts.findByEmail(normalizeEmail(email));
    if (!account) return null;
    const token = randomBytes(32).toString('hex');
    await this.resets.replace(account.id, hashToken(token), new Date(Date.now() + RESET_LINK_MS));
    return { email: account.email, token };
  }

  /**
   * Set a new password from a reset link. The link works once; every session
   * of the account is signed out.
   *
   * @returns `false` when the link is unknown or expired.
   */
  async resetPassword(token: string, newPassword: string): Promise<boolean> {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    return this.transaction(async ({ accounts, sessions, resets }) => {
      const accountId = await resets.take(hashToken(token), new Date());
      if (!accountId) return false;
      await accounts.setPasswordHash(accountId, passwordHash);
      await sessions.removeForAccount(accountId);
      return true;
    });
  }

  async setUnits(userId: string, units: Units): Promise<void> {
    await this.accounts.setUnits(userId, units);
  }

  /** Whether pest advice lists conventional products beside organic ones (ADR 0044). */
  async setShowConventional(userId: string, show: boolean): Promise<void> {
    await this.accounts.setShowConventional(userId, show);
  }

  async ensureAdmin(email: string, password: string): Promise<AuthUser> {
    const existing = await this.login(email, password);
    const user = existing ? existing.user : await this.register(email, password, 'Admin');
    await this.accounts.setRole(user.id, 'admin');
    return { ...user, role: 'admin' };
  }
}

/** How long a sign-in lasts. */
const SESSION_MS = 1000 * 60 * 60 * 24 * 14;

/** How long a password reset link works. */
export const RESET_LINK_MS = 60 * 60 * 1000;

export const EMAIL_TAKEN_MESSAGE = 'An account with this email already exists. Sign in instead.';

function emailTaken(): Error & { code: 'CONFLICT' } {
  const err = new Error(EMAIL_TAKEN_MESSAGE) as Error & { code: 'CONFLICT' };
  err.code = 'CONFLICT';
  return err;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function mapUser(user: AccountRecord): AuthUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    units: user.units === 'metric' ? 'metric' : 'imperial',
    showConventional: user.showConventional,
  };
}

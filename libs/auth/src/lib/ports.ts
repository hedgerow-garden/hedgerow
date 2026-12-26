// What accounts and sessions read and write, in auth's own words (ADR 0057).
// The API passes the account-data repositories; this library never names one.
// Tokens are stored only as their SHA-256 hash, which is what every method
// here takes.

/** An account as the app sees it. */
export interface AccountRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: string;
  /** imperial or metric. */
  units: string;
  /** Pest advice lists conventional products too (ADR 0044). */
  showConventional: boolean;
}

/** Where accounts are kept. Emails are stored trimmed and lower-cased. */
export interface AccountStore {
  /** @returns `null` when an account already has the email. */
  create(account: {
    email: string;
    passwordHash: string;
    displayName: string | null;
    role: string;
  }): Promise<AccountRecord | null>;
  /** @returns `null` when no account has the email. */
  findByEmail(email: string): Promise<(AccountRecord & { passwordHash: string }) | null>;
  /** @returns `null` when there is no such account. */
  passwordHashOf(id: string): Promise<string | null>;
  setPasswordHash(id: string, passwordHash: string): Promise<void>;
  setRole(id: string, role: string): Promise<void>;
  /** @returns `false` when no account has the email. */
  setRoleByEmail(email: string, role: string): Promise<boolean>;
  setUnits(id: string, units: string): Promise<void>;
  setShowConventional(id: string, show: boolean): Promise<void>;
  /** The names of properties the account owns that someone else also belongs to. */
  sharedPropertyNames(ownerId: string): Promise<string[]>;
  /** Deletes the account; its sessions, memberships, and sole-owner properties go with it. */
  delete(id: string): Promise<void>;
}

/** Where sign-in sessions are kept. */
export interface SessionStore {
  add(accountId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  /** @returns `null` when the session is unknown or expired at `now`. */
  accountFor(tokenHash: string, now: Date): Promise<AccountRecord | null>;
  remove(tokenHash: string): Promise<void>;
  /** Signs an account out everywhere, except the session `keepTokenHash` names. */
  removeForAccount(accountId: string, keepTokenHash?: string): Promise<void>;
  /** Deletes every session expired at `now`. */
  removeExpired(now: Date): Promise<void>;
}

/** Where password reset links are kept, one at most per account. */
export interface PasswordResetStore {
  /** Saves a link for the account; any earlier one stops working. */
  replace(accountId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  /**
   * Uses a link up.
   *
   * @returns Whose link it was, or `null` when it is unknown or expired at `now`.
   */
  take(tokenHash: string, now: Date): Promise<string | null>;
}

/** What auth writes together, inside one transaction. */
export interface AccountWrites {
  accounts: AccountStore;
  sessions: SessionStore;
  resets: PasswordResetStore;
}

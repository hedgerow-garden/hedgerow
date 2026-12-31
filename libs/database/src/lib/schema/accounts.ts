// Accounts and sign-in: members, their sessions, and password resets.
import { pgTable, uuid, text, timestamp, index, boolean } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('user'),
  /** The member asked for the daily reminder email. */
  emailDigest: boolean('email_digest').notNull().default(false),
  /** imperial or metric: how this member sees lengths (stored in inches either way). */
  units: text('units').notNull().default('imperial'),
  /** Pest advice lists conventional products beside organic ones (ADR 0044, #344). */
  showConventional: boolean('show_conventional').notNull().default(false),
  /** The member's IANA time zone, for when reminders go out; null for the server's (ADR 0061). */
  timeZone: text('time_zone'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Every sign-in deletes expired sessions; a password change ends a member's others.
  (t) => [
    index('sessions_user_id_idx').on(t.userId),
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

/**
 * One-time password reset links. Only the token's SHA-256 is stored; a row is
 * deleted when its link is used, when a newer one is made, or with the user.
 */
export const passwordResets = pgTable(
  'password_resets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('password_resets_user_id_idx').on(t.userId)],
);

/**
 * One row per failed sign-in, sign-up, reset, or password check, so the
 * limits hold across restarts and API instances. The key is a SHA-256 hash of
 * what was limited (an email address, a client IP, a member), never the value.
 */
export const authFailures = pgTable(
  'auth_failures',
  {
    keyHash: text('key_hash').notNull(),
    failedAt: timestamp('failed_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('auth_failures_key_idx').on(t.keyHash, t.failedAt),
    index('auth_failures_failed_at_idx').on(t.failedAt),
  ],
);

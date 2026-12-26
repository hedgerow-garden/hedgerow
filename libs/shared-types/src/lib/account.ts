import { z } from 'zod';
import { UNITS } from './garden.schemas';

const enterEmail = 'Enter your email address';
const enterPassword = 'Enter your password';

/**
 * A password to set. bcrypt reads only its first 72 bytes, so anything after
 * would not protect the account: refuse it rather than ignore it silently.
 */
const newPassword = z
  .string({ error: 'The new password needs at least 8 characters' })
  .min(8, 'The new password needs at least 8 characters')
  .refine((p) => new TextEncoder().encode(p).length <= 72, {
    error: 'Use a password of at most 72 bytes (about 72 letters, fewer with accents or emoji)',
  });

export const authLoginSchema = z
  .object(
    {
      email: z.email({ error: enterEmail }),
      password: z.string({ error: enterPassword }).min(1, enterPassword),
    },
    { error: enterEmail },
  )
  .meta({ id: 'AuthLogin', description: 'An email address and password to sign in with.' });

export const authRegisterSchema = z
  .object(
    {
      email: z.email({ error: enterEmail }),
      password: newPassword,
      displayName: z
        .string({ error: 'A name is at most 120 characters' })
        .min(1, 'A name is at most 120 characters')
        .max(120, 'A name is at most 120 characters')
        .optional(),
    },
    { error: enterEmail },
  )
  .meta({ id: 'AuthRegister', description: 'A new account.' });

export const changePasswordSchema = z
  .strictObject(
    {
      currentPassword: z
        .string({ error: 'Enter your current password' })
        .min(1, 'Enter your current password'),
      newPassword,
    },
    { error: 'Enter your current password' },
  )
  .meta({ id: 'ChangePassword', description: 'The current password, and the one to use.' });

export const deleteAccountSchema = z
  .strictObject(
    { password: z.string({ error: enterPassword }).min(1, enterPassword) },
    { error: enterPassword },
  )
  .meta({ id: 'DeleteAccount', description: 'The password, to confirm deleting the account.' });

export const passwordResetRequestSchema = z
  .strictObject({ email: z.email({ error: enterEmail }) }, { error: enterEmail })
  .meta({ id: 'PasswordResetRequest', description: 'Where to email a reset link.' });

export const passwordResetSchema = z
  .strictObject(
    {
      token: z
        .string({ error: 'This reset link is not complete' })
        .regex(/^[0-9a-f]{64}$/, 'This reset link is not complete'),
      password: newPassword,
    },
    { error: 'This reset link is not complete' },
  )
  .meta({ id: 'PasswordReset', description: "A reset link's token and the new password." });

/** The signed-in member, as sign-up and sign-in answer. */
export const sessionUserSchema = z
  .object({
    id: z.guid(),
    email: z.string(),
    displayName: z.string().nullable(),
    /** `admin` may run the catalog pipeline; everyone else is `user`. */
    role: z.string(),
    units: z.enum(UNITS),
    /** Pest advice lists conventional products beside organic ones (ADR 0044). */
    showConventional: z.boolean(),
  })
  .meta({ id: 'SessionUser', description: 'The signed-in member.' });

/** The signed-in member; see {@link sessionUserSchema}. */
export interface SessionUserDto extends z.infer<typeof sessionUserSchema> {}

/** What sign-up and sign-in answer; the session itself is the cookie. */
export const sessionSchema = z
  .object({ user: sessionUserSchema })
  .meta({ id: 'Session', description: 'The member a new session belongs to.' });

/** What sign-up and sign-in answer; see {@link sessionSchema}. */
export interface SessionDto extends z.infer<typeof sessionSchema> {}

export const passwordResetOptionsSchema = z
  .object({
    /** Whether this server can email a reset link (SMTP and APP_URL set). */
    byEmail: z.boolean(),
  })
  .meta({ id: 'PasswordResetOptions', description: 'How a password can be reset here.' });

/** How a password can be reset on this server; see {@link passwordResetOptionsSchema}. */
export interface PasswordResetOptionsDto extends z.infer<typeof passwordResetOptionsSchema> {}

/** Docker's health check: the API and its database answer. */
export const healthSchema = z
  .object({ status: z.literal('ok') })
  .meta({ id: 'Health', description: 'The API and its database answer.' });

/** A sign-in, as parsed. */
export type AuthLogin = z.infer<typeof authLoginSchema>;
/** A new account, as parsed. */
export type AuthRegister = z.infer<typeof authRegisterSchema>;
/** A password change, as parsed. */
export type ChangePassword = z.infer<typeof changePasswordSchema>;
/** An account deletion, as parsed. */
export type DeleteAccount = z.infer<typeof deleteAccountSchema>;
/** A reset link request, as parsed. */
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;
/** A new password from a reset link, as parsed. */
export type PasswordReset = z.infer<typeof passwordResetSchema>;

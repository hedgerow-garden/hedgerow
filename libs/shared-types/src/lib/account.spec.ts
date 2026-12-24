import { describe, expect, it } from 'vitest';
import {
  authLoginSchema,
  authRegisterSchema,
  changePasswordSchema,
  deleteAccountSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
} from './account';

describe('auth schemas', () => {
  it('accepts login credentials', () => {
    const parsed = authLoginSchema.parse({
      email: 'gardener@example.com',
      password: 'x',
    });
    expect(parsed.email).toBe('gardener@example.com');
  });

  it('rejects short passwords on register', () => {
    expect(() => authRegisterSchema.parse({ email: 'a@b.com', password: 'short' })).toThrow();
  });

  it('refuses a new password longer than the 72 bytes bcrypt reads', () => {
    const ok = authRegisterSchema.safeParse({ email: 'a@b.com', password: 'a'.repeat(72) });
    expect(ok.success).toBe(true);
    const long = authRegisterSchema.safeParse({ email: 'a@b.com', password: 'a'.repeat(73) });
    expect(long.success).toBe(false);
    // 19 emoji are 76 bytes though only 19 characters.
    const emoji = changePasswordSchema.safeParse({
      currentPassword: 'x',
      newPassword: '🌱'.repeat(19),
    });
    expect(emoji.success).toBe(false);
    expect(
      passwordResetSchema.safeParse({ token: 'a'.repeat(64), password: 'b'.repeat(73) }).success,
    ).toBe(false);
  });

  it('answers a missing or extra field in words a household can act on', () => {
    const message = (r: { error?: { issues: { message: string }[] } }) =>
      r.error?.issues[0]?.message;
    expect(message(authLoginSchema.safeParse({ email: 'nope', password: 'x' }))).toBe(
      'Enter your email address',
    );
    expect(message(authLoginSchema.safeParse(undefined))).toBe('Enter your email address');
    expect(message(deleteAccountSchema.safeParse({ password: 'x', extra: 1 }))).toBe(
      'Enter your password',
    );
    expect(message(passwordResetRequestSchema.safeParse({}))).toBe('Enter your email address');
  });
});

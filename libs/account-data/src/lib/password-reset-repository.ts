import { and, eq, gt } from 'drizzle-orm';
import { passwordResets, type AppDatabase } from '@hedgerow/database';

/** Password reset links, one at most per account, by the SHA-256 hash of their token. */
export class PasswordResetRepository {
  constructor(private readonly db: AppDatabase) {}

  /** Saves a link for the account; any earlier one is deleted in the same transaction. */
  async replace(accountId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(passwordResets).where(eq(passwordResets.userId, accountId));
      await tx.insert(passwordResets).values({ userId: accountId, tokenHash, expiresAt });
    });
  }

  /**
   * Deletes a link that is still valid at `now`, so it works once.
   *
   * @returns Whose link it was, or `null` when it is unknown or expired.
   */
  async take(tokenHash: string, now: Date): Promise<string | null> {
    const [row] = await this.db
      .delete(passwordResets)
      .where(and(eq(passwordResets.tokenHash, tokenHash), gt(passwordResets.expiresAt, now)))
      .returning({ userId: passwordResets.userId });
    return row?.userId ?? null;
  }
}

import { and, eq, gt, lt, ne } from 'drizzle-orm';
import { sessions, users, type AppDatabase } from '@hedgerow/database';

/** Sign-in sessions, by the SHA-256 hash of their token. */
export class SessionRepository {
  constructor(private readonly db: AppDatabase) {}

  async add(accountId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.db.insert(sessions).values({ userId: accountId, tokenHash, expiresAt });
  }

  /** @returns `null` when the session is unknown or expired at `now`. */
  async accountFor(tokenHash: string, now: Date) {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        units: users.units,
        showConventional: users.showConventional,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);
    return row ?? null;
  }

  async remove(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  /** Every session of the account, except the one `keepTokenHash` names. */
  async removeForAccount(accountId: string, keepTokenHash?: string): Promise<void> {
    await this.db
      .delete(sessions)
      .where(
        and(
          eq(sessions.userId, accountId),
          keepTokenHash === undefined ? undefined : ne(sessions.tokenHash, keepTokenHash),
        ),
      );
  }

  async removeExpired(now: Date): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, now));
  }
}

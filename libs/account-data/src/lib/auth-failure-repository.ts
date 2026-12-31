import { and, asc, eq, gt, lt } from 'drizzle-orm';
import { authFailures, type AppDatabase } from '@hedgerow/database';

/** Failed attempts, by the hash of what was limited (ADR 0066). */
export class AuthFailureRepository {
  constructor(private readonly db: AppDatabase) {}

  /** When each failure for this key after `since` happened, oldest first. */
  async since(keyHash: string, since: Date): Promise<Date[]> {
    const rows = await this.db
      .select({ failedAt: authFailures.failedAt })
      .from(authFailures)
      .where(and(eq(authFailures.keyHash, keyHash), gt(authFailures.failedAt, since)))
      .orderBy(asc(authFailures.failedAt));
    return rows.map((row) => row.failedAt);
  }

  /** Records a failure, and deletes every key's failures from before `forgetBefore`. */
  async add(keyHash: string, at: Date, forgetBefore: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(authFailures).where(lt(authFailures.failedAt, forgetBefore));
      await tx.insert(authFailures).values({ keyHash, failedAt: at });
    });
  }

  async clear(keyHash: string): Promise<void> {
    await this.db.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
  }
}

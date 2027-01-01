import { and, eq } from 'drizzle-orm';
import { type AppDatabase, calendarFeeds, gardenMemberships, users } from '@hedgerow/database';

/**
 * Members' calendar links, one per member and property, kept as the SHA-256
 * of their token only.
 *
 * @see ADR 0055
 */
export class CalendarFeedRepository {
  constructor(private readonly db: AppDatabase) {}

  /** Store a member's link for a property, replacing an earlier one. */
  async save(userId: string, gardenId: string, tokenHash: string): Promise<void> {
    await this.db
      .insert(calendarFeeds)
      .values({ userId, gardenId, tokenHash })
      .onConflictDoUpdate({
        target: [calendarFeeds.userId, calendarFeeds.gardenId],
        set: { tokenHash, createdAt: new Date() },
      });
  }

  /** When the member's link for a property was made; `null` when there is none. */
  async madeAt(userId: string, gardenId: string): Promise<Date | null> {
    const [row] = await this.db
      .select({ createdAt: calendarFeeds.createdAt })
      .from(calendarFeeds)
      .where(and(eq(calendarFeeds.userId, userId), eq(calendarFeeds.gardenId, gardenId)))
      .limit(1);
    return row?.createdAt ?? null;
  }

  async remove(userId: string, gardenId: string): Promise<void> {
    await this.db
      .delete(calendarFeeds)
      .where(and(eq(calendarFeeds.userId, userId), eq(calendarFeeds.gardenId, gardenId)));
  }

  /**
   * Whose link a token hash is, for which property, and the member's time
   * zone (`null` when they have none).
   *
   * @returns `null` for an unknown or replaced link, or once the member has
   *   left the property.
   */
  async resolve(
    tokenHash: string,
  ): Promise<{ userId: string; gardenId: string; timeZone: string | null } | null> {
    const [row] = await this.db
      .select({
        userId: calendarFeeds.userId,
        gardenId: calendarFeeds.gardenId,
        timeZone: users.timeZone,
      })
      .from(calendarFeeds)
      .innerJoin(users, eq(users.id, calendarFeeds.userId))
      .innerJoin(
        gardenMemberships,
        and(
          eq(gardenMemberships.userId, calendarFeeds.userId),
          eq(gardenMemberships.gardenId, calendarFeeds.gardenId),
        ),
      )
      .where(eq(calendarFeeds.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }
}

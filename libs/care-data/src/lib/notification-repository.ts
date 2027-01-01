import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { type AppDatabase, pushSubscriptions, reminderDeliveries, users } from '@hedgerow/database';

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A member's reminder settings, their push devices, and the once-a-day send record. */
export class NotificationRepository {
  constructor(private readonly db: AppDatabase) {}

  async settings(
    userId: string,
  ): Promise<{ emailDigest: boolean; pushDevices: number; timeZone: string | null }> {
    const [user] = await this.db
      .select({ emailDigest: users.emailDigest, timeZone: users.timeZone })
      .from(users)
      .where(eq(users.id, userId));
    const [devices] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    return {
      emailDigest: user?.emailDigest ?? false,
      pushDevices: devices?.n ?? 0,
      timeZone: user?.timeZone ?? null,
    };
  }

  /** The member's IANA time zone for reminders (ADR 0061); checked by the caller. */
  async setTimeZone(userId: string, timeZone: string): Promise<void> {
    await this.db.update(users).set({ timeZone }).where(eq(users.id, userId));
  }

  async setEmailDigest(userId: string, enabled: boolean): Promise<void> {
    await this.db.update(users).set({ emailDigest: enabled }).where(eq(users.id, userId));
  }

  /** A browser's endpoint is unique; signing in as someone else on it moves it to them. */
  async addPush(userId: string, input: PushSubscriptionInput): Promise<void> {
    await this.db
      .insert(pushSubscriptions)
      .values({ userId, ...input })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { userId, p256dh: input.p256dh, auth: input.auth },
      });
  }

  async removePushForUser(userId: string, endpoint: string): Promise<void> {
    await this.db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
  }

  async removePush(endpoint: string): Promise<void> {
    await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
  }

  /** Members with a push device or the daily email on. */
  async recipients() {
    const withPush = this.db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions);
    const rows = await this.db
      .select({
        userId: users.id,
        email: users.email,
        emailDigest: users.emailDigest,
        units: users.units,
        timeZone: users.timeZone,
      })
      .from(users)
      .where(or(eq(users.emailDigest, true), inArray(users.id, withPush)));
    if (rows.length === 0) return [];
    const devices = await this.db
      .select()
      .from(pushSubscriptions)
      .where(
        inArray(
          pushSubscriptions.userId,
          rows.map((row) => row.userId),
        ),
      );
    const userIds = rows.map((row) => row.userId);
    const sent = await this.db
      .select({
        userId: reminderDeliveries.userId,
        channel: reminderDeliveries.channel,
        lastOn: sql<string>`max(${reminderDeliveries.sentOn})`,
      })
      .from(reminderDeliveries)
      .where(inArray(reminderDeliveries.userId, userIds))
      .groupBy(reminderDeliveries.userId, reminderDeliveries.channel);
    return rows.map((row) => ({
      ...row,
      units: row.units === 'metric' ? ('metric' as const) : ('imperial' as const),
      push: devices
        .filter((device) => device.userId === row.userId)
        .map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth })),
      lastSent: Object.fromEntries(
        sent.filter((s) => s.userId === row.userId).map((s) => [s.channel, s.lastOn]),
      ),
    }));
  }

  /**
   * Takes the day's slot for this member and channel.
   *
   * @param day - `YYYY-MM-DD`.
   * @returns `false` when the slot was already taken.
   */
  async claim(userId: string, channel: string, day: string): Promise<boolean> {
    const rows = await this.db
      .insert(reminderDeliveries)
      .values({ userId, channel, sentOn: day })
      .onConflictDoNothing()
      .returning();
    return rows.length > 0;
  }

  async release(userId: string, channel: string, day: string): Promise<void> {
    await this.db
      .delete(reminderDeliveries)
      .where(
        and(
          eq(reminderDeliveries.userId, userId),
          eq(reminderDeliveries.channel, channel),
          eq(reminderDeliveries.sentOn, day),
        ),
      );
  }
}

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { NotificationRepository } from '@hedgerow/care-data';
import { type AppDatabase } from '@hedgerow/database';
import { ReminderDelivery, todayFor } from '@hedgerow/reminder-delivery';
import { DATABASE } from '../database/database.tokens';
import { todaySources } from '../gardens/today-sources';
import { notificationConfig } from './notification-config';
import { smtpEmailSender, webPushSender } from './senders';

const CHECK_EVERY_MS = 10 * 60 * 1000;

/**
 * Sends each member the day's reminders once the configured hour has passed
 * in their own time zone, or the server's (TZ) when they have none (ADR 0061).
 * Checks every ten minutes; each member gets at most one push and one email a
 * day, so restarts and several API instances do not send twice.
 */
@Injectable()
export class ReminderScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReminderScheduler.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly delivery: ReminderDelivery | null;
  private readonly hour: number;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    const config = notificationConfig();
    this.hour = config.reminderHour;
    const push = config.push ? webPushSender(config.push) : undefined;
    const email = config.smtp ? smtpEmailSender(config.smtp) : undefined;
    const sources = todaySources(bundle.db);
    this.delivery =
      push || email
        ? new ReminderDelivery(
            new NotificationRepository(bundle.db),
            (userId, day) => todayFor(sources, userId, day),
            { push, email },
            { appUrl: config.appUrl, reminderHour: config.reminderHour },
          )
        : null;
  }

  onApplicationBootstrap() {
    if (!this.delivery) return;
    this.logger.log(`reminders.scheduled hour=${this.hour}`);
    void this.tick();
    this.timer = setInterval(() => void this.tick(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    if (!this.delivery || this.running) return;
    this.running = true;
    // ponytail: every tick rebuilds Today for each recipient past their hour,
    // even ones already sent (the claim only stops a second send). Fine for a
    // household; for many members, skip users with today's slots taken in
    // recipients().
    try {
      const sent = await this.delivery.run(now);
      if (sent.push || sent.email) {
        this.logger.log(`reminders.sent push=${sent.push} email=${sent.email}`);
      }
    } catch (err) {
      this.logger.error(
        `reminders.failed ${err instanceof Error ? err.message : String(err)}`,
        err instanceof Error ? err.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }
}

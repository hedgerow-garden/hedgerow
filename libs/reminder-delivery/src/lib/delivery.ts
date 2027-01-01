import type { TodayDto, Units } from '@hedgerow/shared-types';
import { localTime } from './local-time';
import { digestEmail, pushMessage } from './messages';

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface Recipient {
  userId: string;
  email: string;
  emailDigest: boolean;
  /** How the member reads temperatures, for weather alerts. */
  units?: Units;
  /** The member's IANA time zone; null for the server's (ADR 0061). */
  timeZone?: string | null;
  push: PushSubscriptionRecord[];
  /** The last day (`YYYY-MM-DD`) each channel was sent, so a member already sent today is skipped. */
  lastSent?: Partial<Record<Channel, string>>;
}

export type Channel = 'push' | 'email';

export interface DeliveryStore {
  /** Members with at least one device for push or the daily email on. */
  recipients(): Promise<Recipient[]>;
  /** True when this call took the day's slot; false when it was taken already. */
  claim(userId: string, channel: Channel, day: string): Promise<boolean>;
  /** Gives the slot back after a failed send, so a later run retries. */
  release(userId: string, channel: Channel, day: string): Promise<void>;
  removePush(endpoint: string): Promise<void>;
}

export interface PushSender {
  /** `gone` when the browser has dropped the subscription. */
  send(subscription: PushSubscriptionRecord, payload: string): Promise<'sent' | 'gone'>;
}

export interface EmailSender {
  send(to: string, subject: string, text: string): Promise<void>;
}

/**
 * Sends each member at most one push and one email a day, listing what is
 * due, once their own clock reaches the reminder hour. A channel with no
 * sender configured is skipped.
 *
 * @see ADR 0022, ADR 0061
 */
export class ReminderDelivery {
  private readonly appUrl: string;
  private readonly reminderHour: number;

  /**
   * @param options - `appUrl` for the email's link; `reminderHour`, 0 to 23,
   *   the hour of each member's own day from which their reminders go out.
   */
  constructor(
    private readonly store: DeliveryStore,
    private readonly today: (userId: string, day: string) => Promise<TodayDto>,
    private readonly senders: { push?: PushSender; email?: EmailSender },
    options: { appUrl?: string; reminderHour: number },
  ) {
    this.appUrl = options.appUrl ?? '';
    this.reminderHour = options.reminderHour;
  }

  /**
   * Sends to every member whose day has reached the reminder hour, for that
   * day; members still before it are left for a later run.
   *
   * @returns How many members were sent a push, and an email.
   */
  async run(now: Date): Promise<{ push: number; email: number }> {
    const sent = { push: 0, email: 0 };
    for (const recipient of await this.store.recipients()) {
      const { day, hour } = localTime(now, recipient.timeZone ?? null);
      if (hour < this.reminderHour) continue;
      const done = await this.deliver(recipient, day);
      if (done.push) sent.push += 1;
      if (done.email) sent.email += 1;
    }
    return sent;
  }

  /** One member's push and email for the day: whether each was delivered. */
  private async deliver(recipient: Recipient, day: string) {
    const none = { push: false, email: false };
    // A channel already sent today needs no Today built for it; `claim` still
    // stops a second send when two runs race.
    const owed = (channel: Channel) => recipient.lastSent?.[channel] !== day;
    const push = recipient.push.length > 0 && owed('push') ? this.senders.push : undefined;
    const email = recipient.emailDigest && owed('email') ? this.senders.email : undefined;
    if (!push && !email) return none;
    let today: TodayDto;
    try {
      today = await this.today(recipient.userId, day);
    } catch {
      // This member's Today failing skips them for the day; the others still get theirs.
      return none;
    }
    return {
      push: push ? await this.sendPush(push, recipient, today, day) : false,
      email: email ? await this.sendEmail(email, recipient, today, day) : false,
    };
  }

  private async sendPush(push: PushSender, recipient: Recipient, today: TodayDto, day: string) {
    const payload = pushMessage(tasksFor(recipient, today), alertsToSend(today), recipient.units);
    if (!payload || !(await this.store.claim(recipient.userId, 'push', day))) return false;
    let delivered = false;
    for (const subscription of recipient.push) {
      try {
        const result = await push.send(subscription, payload);
        if (result === 'gone') await this.store.removePush(subscription.endpoint);
        else delivered = true;
      } catch {
        /* one device failing does not stop the others */
      }
    }
    if (!delivered) await this.store.release(recipient.userId, 'push', day);
    return delivered;
  }

  private async sendEmail(email: EmailSender, recipient: Recipient, today: TodayDto, day: string) {
    const message = digestEmail(
      tasksFor(recipient, today),
      this.appUrl,
      alertsToSend(today),
      recipient.units,
    );
    if (!message || !(await this.store.claim(recipient.userId, 'email', day))) return false;
    try {
      await email.send(recipient.email, message.subject, message.text);
      return true;
    } catch {
      await this.store.release(recipient.userId, 'email', day);
      return false;
    }
  }
}

/** The tasks that are this member's: their own beds' and the household's, not another member's (ADR 0062). */
function tasksFor(recipient: Recipient, today: TodayDto): TodayDto['tasks'] {
  return today.tasks.filter((task) => !task.assignee || task.assignee.userId === recipient.userId);
}

/** Alerts with plants still at risk: one whose every bed is covered says nothing new (ADR 0032). */
function alertsToSend(today: TodayDto): NonNullable<TodayDto['alerts']> {
  return (today.alerts ?? []).filter((alert) => alert.plantings.length > 0);
}

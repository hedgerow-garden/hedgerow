import { Component, OnInit, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import type { NotificationSettingsDto } from '@hedgerow/shared-types';
import { firstValueFrom } from 'rxjs';
import { NotificationsApiService } from '@hedgerow/web-today-data-access';
import { errorMessage, UserFacingError } from '@hedgerow/web-shared-data-access';

/** Push on this device and the daily email, for the signed-in member. */
@Component({
  selector: 'og-reminder-settings',
  standalone: true,
  template: `
    @if (settings(); as s) {
      <section class="card reminder-settings" aria-labelledby="reminder-settings-heading">
        <h3 id="reminder-settings-heading">Reminders</h3>
        <p class="muted">
          Due watering, feeding, and harvest tasks, and frost or heat ahead, are sent once a day,
          from {{ hourLabel(s) }} in your time zone.
        </p>
        <label>
          Time zone
          <select name="timeZone" [disabled]="busy()" (change)="setTimeZone($event)">
            @if (!s.timeZone) {
              <option value="" disabled selected>Choose a time zone</option>
            }
            @for (zone of zones(s); track zone) {
              <option [value]="zone" [selected]="zone === s.timeZone">{{ zone }}</option>
            }
          </select>
        </label>
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        @if (!s.pushAvailable) {
          <p class="muted">Push reminders are not set up on this server.</p>
        } @else if (!push.isEnabled) {
          <p class="muted">
            This browser cannot receive push reminders here. Install the app, or use a browser that
            supports notifications.
          </p>
        } @else if (onThisDevice()) {
          <p>
            Push reminders are on for this device.
            <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="pushOff()">
              Turn off on this device
            </button>
          </p>
        } @else {
          <p>
            <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="pushOn(s)">
              Turn on push reminders on this device
            </button>
          </p>
        }
        @if (!s.emailAvailable) {
          <p class="muted">Email reminders are not set up on this server.</p>
        } @else {
          <label>
            <input
              type="checkbox"
              name="emailDigest"
              [checked]="s.emailDigest"
              [disabled]="busy()"
              (change)="setEmail($event)"
            />
            Email me a daily summary
          </label>
        }
      </section>
    }
  `,
})
export class ReminderSettings implements OnInit {
  readonly push = inject(SwPush);
  private readonly api = inject(NotificationsApiService);
  readonly settings = signal<NotificationSettingsDto | null>(null);
  readonly onThisDevice = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly knownZones = Intl.supportedValuesOf('timeZone');

  ngOnInit() {
    void this.load();
  }

  private async load() {
    try {
      const settings = await this.api.settings();
      this.settings.set(settings);
      if (!settings.timeZone) void this.fillTimeZone();
      if (this.push.isEnabled) {
        this.onThisDevice.set((await firstValueFrom(this.push.subscription)) !== null);
      }
    } catch {
      /* the card stays hidden; Today still works without it */
    }
  }

  /** A member with no time zone yet gets this browser's, without being asked (ADR 0061). */
  private async fillTimeZone() {
    const timeZone = browserTimeZone();
    try {
      await this.api.setTimeZone(timeZone);
      this.settings.update((s) => (s ? { ...s, timeZone } : s));
    } catch {
      // Offline or refused: the server's zone stays in use, and the next visit tries again.
    }
  }

  /** Every zone this browser knows, with the member's own kept if it is not among them. */
  zones(s: NotificationSettingsDto): string[] {
    const known = this.knownZones;
    return s.timeZone && !known.includes(s.timeZone) ? [s.timeZone, ...known] : known;
  }

  async setTimeZone(event: Event) {
    const timeZone = (event.target as HTMLSelectElement).value;
    await this.run(async () => {
      await this.api.setTimeZone(timeZone);
      this.settings.update((s) => (s ? { ...s, timeZone } : s));
    });
  }

  hourLabel(s: NotificationSettingsDto) {
    return `${String(s.reminderHour).padStart(2, '0')}:00`;
  }

  async pushOn(s: NotificationSettingsDto) {
    const serverPublicKey = s.vapidPublicKey;
    if (!serverPublicKey) return;
    await this.run(async () => {
      const sub = (await this.push.requestSubscription({ serverPublicKey })).toJSON();
      if (!sub.endpoint || !sub.keys?.['p256dh'] || !sub.keys?.['auth']) {
        throw new UserFacingError('This browser did not give a push subscription');
      }
      await this.api.subscribe({
        endpoint: sub.endpoint,
        keys: { p256dh: sub.keys['p256dh'], auth: sub.keys['auth'] },
      });
      this.onThisDevice.set(true);
    });
  }

  async pushOff() {
    await this.run(async () => {
      const sub = await firstValueFrom(this.push.subscription);
      if (sub) {
        await this.api.unsubscribe(sub.endpoint);
        await this.push.unsubscribe();
      }
      this.onThisDevice.set(false);
    });
  }

  async setEmail(event: Event) {
    const enabled = (event.target as HTMLInputElement).checked;
    await this.run(async () => {
      await this.api.setEmailDigest(enabled);
      this.settings.update((s) => (s ? { ...s, emailDigest: enabled } : s));
    });
  }

  private async run(action: () => Promise<void>) {
    this.error.set('');
    this.busy.set(true);
    try {
      await action();
    } catch (err) {
      this.error.set(messageFrom(err));
    } finally {
      this.busy.set(false);
    }
  }
}

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function messageFrom(err: unknown): string {
  // A blocked notification permission lands here.
  if (err instanceof Error && /denied|permission/i.test(err.message)) {
    return 'Notifications are blocked for this site. Allow them in the browser settings.';
  }
  return errorMessage(err, 'Could not save the reminder setting');
}

import { Component, OnInit, inject, input, signal } from '@angular/core';
import { formatDay } from '@hedgerow/web-ui';
import { NoticeService } from '../ui/notice.service';
import { errorMessage } from '../ui/error-message';
import { GardensApiService } from './gardens-api.service';

/**
 * Settings: a member's calendar link for the property, to subscribe to its
 * tasks and sowing windows from a calendar app. The link is shown once,
 * when it is made (ADR 0055).
 */
@Component({
  selector: 'og-calendar-feed',
  standalone: true,
  styles: `
    :host {
      display: block;
    }
    input {
      width: 100%;
    }
  `,
  template: `
    <h4>Calendar</h4>
    <p class="muted">
      Subscribe from a calendar app to see this property's tasks and sowing windows. Anyone with the
      link can see them, so keep it to yourself.
    </p>
    @if (link(); as url) {
      <p role="status">Copy this link into your calendar app now. It is shown only once.</p>
      <input readonly aria-label="Calendar link" [value]="url" (focus)="select($event)" />
      <div class="filters">
        <button type="button" class="btn btn-primary" (click)="copy(url)">Copy link</button>
        <a class="btn btn-secondary" [href]="webcal(url)">Open in calendar app</a>
      </div>
    } @else if (madeAt(); as made) {
      <p>You made a calendar link on {{ formatDay(made.slice(0, 10)) }}.</p>
    }
    @if (loaded()) {
      <div class="filters">
        <button
          type="button"
          class="btn btn-secondary"
          [attr.aria-busy]="notices.busyMap().has('calendar-feed') || null"
          [disabled]="notices.busyMap().has('calendar-feed')"
          (click)="make()"
        >
          {{ madeAt() ? 'Make a new link' : 'Make a calendar link' }}
        </button>
        @if (madeAt()) {
          <button
            type="button"
            class="btn btn-secondary"
            [disabled]="notices.busyMap().has('calendar-feed')"
            (click)="turnOff()"
          >
            Turn off
          </button>
        }
      </div>
      @if (madeAt() && !link()) {
        <p class="muted">A new link stops the old one.</p>
      }
    }
  `,
})
export class CalendarFeedSection implements OnInit {
  private readonly api = inject(GardensApiService);
  readonly notices = inject(NoticeService);
  readonly gardenId = input.required<string>();
  readonly formatDay = formatDay;
  readonly madeAt = signal<string | null>(null);
  /** The new link, while this page is open; never fetched again. */
  readonly link = signal<string | null>(null);
  readonly loaded = signal(false);

  ngOnInit() {
    void this.load();
  }

  private async load() {
    try {
      this.madeAt.set((await this.api.calendarFeed(this.gardenId())).madeAt);
      this.loaded.set(true);
    } catch (err) {
      this.notices.error(errorMessage(err, 'Could not load the calendar link'));
    }
  }

  async make() {
    await this.notices.run('calendar-feed', async () => {
      try {
        const { token } = await this.api.makeCalendarFeed(this.gardenId());
        this.link.set(`${location.origin}/api/calendar.ics?token=${token}`);
        this.madeAt.set(new Date().toISOString());
      } catch (err) {
        this.notices.error(errorMessage(err, 'Could not make a calendar link'));
      }
    });
  }

  async turnOff() {
    await this.notices.run('calendar-feed', async () => {
      try {
        await this.api.turnOffCalendarFeed(this.gardenId());
        this.link.set(null);
        this.madeAt.set(null);
        this.notices.success('Calendar link turned off');
      } catch (err) {
        this.notices.error(errorMessage(err, 'Could not turn off the calendar link'));
      }
    });
  }

  async copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      this.notices.success('Link copied');
    } catch {
      // No clipboard (an insecure origin, or permission refused): the field
      // is selected instead, for the member to copy.
      this.notices.error('Select the link and copy it');
    }
  }

  /** The same link as `webcal:`, which a phone hands to its calendar app. */
  webcal(url: string): string {
    return url.replace(/^https?:/, 'webcal:');
  }

  select(event: Event) {
    (event.target as HTMLInputElement).select();
  }
}

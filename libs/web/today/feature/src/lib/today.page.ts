import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { alertAdvice, alertHeadline } from '@hedgerow/reminder-delivery/messages';
import type { TodayDto, TodayTaskDto } from '@hedgerow/shared-types';
import { AuthApiService, errorMessage } from '@hedgerow/web-shared-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { RemindersApiService } from '@hedgerow/web-care-data-access';
import { EmptyState, NoticeService } from '@hedgerow/web-shared-ui';
import { ReminderSettings } from './reminder-settings';
import { groupTodayTasks, type TodayGroup } from '@hedgerow/web-today-util';
import { localIso } from '@hedgerow/web-shared-util';

type Alert = NonNullable<TodayDto['alerts']>[number];
type CoveredBed = NonNullable<Alert['covered']>[number];

/** The home page: what needs doing today across every property. */
@Component({
  standalone: true,
  imports: [RouterLink, EmptyState, ReminderSettings],
  template: `
    <h2>Today</h2>
    @if (error()) {
      <p class="error">{{ error() }}</p>
    }
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (!hasProperties()) {
      <og-empty-state
        title="No properties yet"
        body="Add your garden as a property. Watering, feeding, and harvest tasks, and crops to sow this week, then show up here."
      >
        <a class="btn btn-primary" routerLink="/gardens">Add a property</a>
      </og-empty-state>
    } @else if (groups().length === 0 && alerts().length === 0) {
      <og-empty-state
        title="Nothing to do today"
        body="Watering, feeding, and harvest tasks, and crops whose sowing window opens this week, show up here once your beds have plantings."
      >
        <a class="btn btn-secondary" routerLink="/gardens">Your properties</a>
      </og-empty-state>
    } @else {
      @if (alerts().length) {
        <section class="weather-alerts" aria-labelledby="weather-heading">
          <h3 id="weather-heading">Weather</h3>
          <ul class="card-list">
            @for (alert of alerts(); track alert.gardenId + alert.kind) {
              <li class="row weather-alert" [attr.data-kind]="alert.kind">
                <div>
                  <strong>{{ headline(alert) }}</strong>
                  <p>
                    <a [routerLink]="['/gardens', alert.gardenId, 'layout']">{{
                      alert.gardenName
                    }}</a>:
                    @if (alert.plantings.length) {
                      {{ advice(alert) }}
                    } @else {
                      every bed at risk is covered.
                    }
                  </p>
                  @if (canEdit(alert)) {
                    <!-- A bed under row cover or in a cold frame, for this night only (ADR 0032). -->
                    @for (bed of bedsAtRisk(alert); track bed.bedId) {
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [disabled]="busy()"
                        [attr.aria-label]="'Mark ' + bed.bedName + ' covered for this frost'"
                        (click)="cover(alert, bed)"
                      >
                        Covered: {{ bed.bedName }}
                      </button>
                    }
                  }
                  @for (bed of alert.covered ?? []; track bed.bedId) {
                    <p class="muted">
                      {{ bed.bedName }} is covered.
                      @if (canEdit(alert)) {
                        <button
                          type="button"
                          class="btn btn-secondary"
                          [disabled]="busy()"
                          [attr.aria-label]="'Undo: ' + bed.bedName + ' covered'"
                          (click)="uncover(alert, bed)"
                        >
                          Undo
                        </button>
                      }
                    </p>
                  }
                </div>
              </li>
            }
          </ul>
        </section>
      }
      @for (group of groups(); track group.gardenId) {
        <section>
          <h3>
            <a [routerLink]="['/gardens', group.gardenId, 'layout']">{{ group.gardenName }}</a>
          </h3>
          @if (group.due.length) {
            <ul class="card-list" [attr.aria-label]="'Due at ' + group.gardenName">
              @for (task of group.due; track taskKey(task)) {
                <li class="row">
                  <div>
                    <strong>{{ task.title }}</strong>
                    <p class="muted">
                      @if (task.bedName) {
                        {{ task.bedName }} ·
                      }
                      <span [class.reminder-overdue]="task.kind === 'overdue'">{{
                        task.kind === 'overdue' ? 'Overdue' : 'Due today'
                      }}</span>
                      @if (task.assignee) {
                        · Looked after by {{ task.assignee.name }}
                      }
                    </p>
                  </div>
                  @if (task.reminder && task.canEdit !== false) {
                    <button
                      type="button"
                      class="btn btn-secondary"
                      [attr.aria-label]="'Done: ' + task.title"
                      (click)="complete(task)"
                    >
                      Done
                    </button>
                  }
                </li>
              }
            </ul>
          }
          @if (group.start.length) {
            <h4>Start this week</h4>
            <ul class="card-list">
              @for (task of group.start; track taskKey(task)) {
                <li class="row">
                  <strong>{{ task.title }}</strong>
                  <a
                    class="btn btn-secondary"
                    [routerLink]="['/gardens', task.gardenId, 'calendar']"
                    >Calendar</a
                  >
                </li>
              }
            </ul>
          }
        </section>
      }
    }
    @if (!loading() && hasProperties()) {
      <og-reminder-settings />
    }
  `,
})
export class TodayPage implements OnInit {
  private readonly gardens = inject(GardensApiService);
  private readonly reminders = inject(RemindersApiService);
  private readonly notices = inject(NoticeService);
  private readonly units = inject(AuthApiService).units;

  readonly loading = signal(true);
  readonly error = signal('');
  readonly hasProperties = signal(false);
  readonly groups = signal<TodayGroup[]>([]);
  /** Frost and heat ahead for plants in beds, soonest first. */
  readonly alerts = signal<Alert[]>([]);
  readonly busy = signal(false);
  private tasks: TodayTaskDto[] = [];
  /** Properties where the member may change things: owners and collaborators. */
  private editable = new Set<string>();

  ngOnInit() {
    void this.load();
  }

  headline(alert: Alert) {
    return alertHeadline(alert, this.units());
  }

  advice(alert: Alert) {
    const text = alertAdvice(alert);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  canEdit(alert: Alert) {
    return alert.kind === 'frost' && this.editable.has(alert.gardenId);
  }

  /** Each bed an alert names, once, for its Covered button. */
  bedsAtRisk(alert: Alert): CoveredBed[] {
    const beds = new Map<string, string>();
    for (const p of alert.plantings) {
      if (p.bedId && !beds.has(p.bedId)) beds.set(p.bedId, p.bedName ?? '');
    }
    return [...beds].map(([bedId, bedName]) => ({ bedId, bedName }));
  }

  cover(alert: Alert, bed: CoveredBed) {
    return this.changeCover(() =>
      this.gardens.coverBed(alert.gardenId, { bedId: bed.bedId, date: alert.date }),
    );
  }

  uncover(alert: Alert, bed: CoveredBed) {
    return this.changeCover(() =>
      this.gardens.uncoverBed(alert.gardenId, { bedId: bed.bedId, date: alert.date }),
    );
  }

  private async changeCover(save: () => Promise<void>) {
    this.error.set('');
    this.busy.set(true);
    try {
      await save();
      this.showToday(await this.gardens.today(localIso()));
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not save the cover'));
    } finally {
      this.busy.set(false);
    }
  }

  taskKey(task: TodayTaskDto) {
    const r = task.reminder;
    return r ? `${r.plantingId}:${r.kind}:${r.dueOn}` : `${task.gardenId}:${task.title}`;
  }

  async complete(task: TodayTaskDto) {
    const r = task.reminder;
    if (!r) return;
    this.error.set('');
    try {
      // Queued when offline, like the Tasks page.
      await this.reminders.complete(
        task.gardenId,
        { plantingId: r.plantingId, kind: r.kind, dueOn: r.dueOn },
        r.intervalDays,
      );
      this.tasks = this.tasks.filter((t) => t !== task);
      this.groups.set(groupTodayTasks(this.tasks));
      this.notices.success(`${task.title}: done`);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not load today’s tasks'));
    }
  }

  private async load() {
    this.loading.set(true);
    try {
      const [page, today] = await Promise.all([
        this.gardens.listAll(),
        this.gardens.today(localIso()),
      ]);
      this.hasProperties.set(page.items.length > 0);
      this.editable = new Set(page.items.filter((g) => g.myRole !== 'viewer').map((g) => g.id));
      this.showToday(today);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not load today’s tasks'));
    } finally {
      this.loading.set(false);
    }
  }

  private showToday(today: TodayDto) {
    this.tasks = today.tasks;
    this.groups.set(groupTodayTasks(this.tasks));
    this.alerts.set([...(today.alerts ?? [])].sort((a, b) => a.date.localeCompare(b.date)));
  }
}

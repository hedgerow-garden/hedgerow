import { formatDay } from '@hedgerow/web-ui';
import { CARE_VERBS, plantName } from '@hedgerow/shared-types';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { RemindersApiService, RemindersColdOfflineError } from './reminders-api.service';
import { PlantingsApiService } from './plantings-api.service';
import { NoticeService } from '../ui/notice.service';
import { type ClientReminderItem, type ClientReminderList } from './reminders-offline.queue';
import { rainForDeviceDay } from './garden-reminders-cache.service';
import { AuthApiService } from '../auth/auth-api.service';
import { waterNote } from './water-note';
import { gramsFromInput, weightUnit } from '@hedgerow/units';
import { errorMessage } from '../ui/error-message';
@Component({
  standalone: true,
  imports: [RouterLink],
  template: `
    <h2>Tasks</h2>
    @if (error()) {
      <p class="error">{{ error() }}</p>
    }
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (coldOffline()) {
      <p class="muted">Connect to load reminders for the first time.</p>
    } @else if (!list()) {
      <p class="muted">Garden unavailable or not found.</p>
    } @else if (list(); as data) {
      @if (data.items.length === 0) {
        @if (emptyGarden()) {
          <p class="muted">Record plantings to see care reminders.</p>
          <p><a [routerLink]="['/gardens', gardenId, 'plantings']">Go to plantings</a></p>
        } @else {
          <p class="muted">Nothing due or not ready yet.</p>
        }
      } @else {
        @for (group of groups(data.items); track group.bedName) {
          <h3>{{ group.bedName }}</h3>
          <ul class="card-list">
            @for (item of group.items; track trackItem(item)) {
              <li class="row">
                <div>
                  <strong>{{ plantName(item) }}</strong>
                  @if (item.status !== 'active') {
                    <span class="badge">No longer offered</span>
                  }
                  <p>
                    <span class="badge">{{ kindLabel(item.kind) }}</span>
                    <span
                      class="badge"
                      [class.reminder-overdue]="
                        item.required !== false && item.urgency === 'overdue'
                      "
                      >{{ urgencyLabel(item) }}</span
                    >
                    due {{ formatDay(item.dueOn) }}
                    @if (item.rainNote) {
                      <span>{{ item.rainNote }}</span>
                    }
                    @if (waterNote(item.deficitMm, units()); as note) {
                      <span class="muted"> · {{ note }}</span>
                    }
                    @if (item.sync === 'pending') {
                      <span class="badge">pending</span>
                    }
                    @if (item.sync === 'failed') {
                      <span class="badge">needs attention</span>
                    }
                  </p>
                  @if (item.kind === 'scout' && canEdit() && item.pests?.length) {
                    <ul class="scout-pests">
                      @for (pest of item.pests; track pest.id) {
                        <li>
                          {{ pest.name }}
                          <a
                            class="btn btn-secondary"
                            [routerLink]="['/gardens', gardenId, 'layout', 'beds', item.plantingId]"
                            [queryParams]="{ pest: pest.id }"
                            [attr.aria-label]="'Found ' + pest.name + ' in ' + item.bedName"
                          >
                            Found
                          </a>
                          <button
                            type="button"
                            class="btn btn-secondary"
                            [attr.aria-label]="'Not a problem here: ' + pest.name"
                            (click)="ignorePest(pest.id)"
                          >
                            Not a problem here
                          </button>
                        </li>
                      }
                    </ul>
                  }
                </div>
                @if (canEdit()) {
                  <div class="filters">
                    @if (item.kind === 'harvest') {
                      <label>
                        Weight ({{ weightUnit(units()) }})
                        <input
                          #weight
                          type="number"
                          min="0"
                          step="0.1"
                          [attr.name]="'weight-' + item.plantingId"
                          (input)="
                            amounts[item.plantingId] = {
                              weight: weight.value,
                              count: amounts[item.plantingId]?.count ?? '',
                            }
                          "
                        />
                      </label>
                      <label>
                        Count
                        <input
                          #count
                          type="number"
                          min="0"
                          step="1"
                          [attr.name]="'count-' + item.plantingId"
                          (input)="
                            amounts[item.plantingId] = {
                              weight: amounts[item.plantingId]?.weight ?? '',
                              count: count.value,
                            }
                          "
                        />
                      </label>
                    }
                    <button type="button" class="btn btn-secondary" (click)="complete(item)">
                      Complete
                    </button>
                    <button type="button" class="btn btn-secondary" (click)="dismiss(item)">
                      Dismiss
                    </button>
                  </div>
                }
              </li>
            }
          </ul>
        }
      }
      @if (data.ignoredPests?.length) {
        <section aria-labelledby="ignored-pests-heading">
          <h3 id="ignored-pests-heading">Not a problem here</h3>
          <p class="muted">Scout tasks for this property leave these out.</p>
          <ul class="card-list">
            @for (pest of data.ignoredPests; track pest.id) {
              <li class="row">
                <span>{{ pest.name }}</span>
                @if (canEdit()) {
                  <button
                    type="button"
                    class="btn btn-secondary"
                    [attr.aria-label]="'Show again: ' + pest.name"
                    (click)="ignorePest(pest.id, true)"
                  >
                    Show again
                  </button>
                }
              </li>
            }
          </ul>
        </section>
      }
    }
  `,
})
export class GardenRemindersPage implements OnInit {
  readonly plantName = plantName;
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(RemindersApiService);
  private readonly plantingsApi = inject(PlantingsApiService);
  private readonly notices = inject(NoticeService);
  readonly formatDay = formatDay;
  readonly waterNote = waterNote;
  readonly units = inject(AuthApiService).units;
  readonly weightUnit = weightUnit;
  /** What was picked, typed next to a Harvest task before it is completed (ADR 0038). */
  amounts: Record<string, { weight: string; count: string }> = {};

  gardenId = '';
  readonly list = signal<ClientReminderList | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly coldOffline = signal(false);
  readonly emptyGarden = signal(false);

  ngOnInit() {
    this.gardenId = this.route.snapshot.paramMap.get('id') ?? '';
    void this.refresh();
  }

  canEdit(): boolean {
    const role = this.list()?.myRole;
    return role === 'owner' || role === 'collaborator';
  }

  trackItem(item: ClientReminderItem) {
    return `${item.plantingId}:${item.kind}:${item.dueOn}:${item.sync ?? ''}`;
  }

  kindLabel(kind: ClientReminderItem['kind']) {
    return CARE_VERBS[kind];
  }

  urgencyLabel(item: ClientReminderItem) {
    if (item.required === false) return 'Not needed';
    if (item.urgency === 'overdue') return 'Overdue';
    if (item.urgency === 'dueToday') return 'Due today';
    return 'Upcoming';
  }

  groups(items: ClientReminderItem[]) {
    const order: string[] = [];
    const byBed = new Map<string, ClientReminderItem[]>();
    for (const item of items) {
      const name = item.bedName?.trim() || 'Not in a bed';
      let list = byBed.get(name);
      if (!list) {
        list = [];
        byBed.set(name, list);
        order.push(name);
      }
      list.push(item);
    }
    order.sort((a, b) => {
      if (a === 'Not in a bed') return 1;
      if (b === 'Not in a bed') return -1;
      return a.localeCompare(b);
    });
    return order.map((bedName) => ({ bedName, items: byBed.get(bedName) ?? [] }));
  }

  async complete(item: ClientReminderItem) {
    const ok = await this.mutate(item, 'complete');
    if (ok && item.kind === 'harvest') await this.logAmount(item);
    if (
      !ok ||
      item.kind !== 'harvest' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return;
    }
    const body = { plantingId: item.plantingId, kind: item.kind, dueOn: item.dueOn };
    this.notices.success('Date saved', () => {
      void this.api.undo(this.gardenId, body).then(() => this.refresh());
    });
  }

  /** Record the amount typed for a completed Harvest task on that day's harvest. */
  private async logAmount(item: ClientReminderItem) {
    const typed = this.amounts[item.plantingId];
    if (!typed) return;
    const { [item.plantingId]: _logged, ...rest } = this.amounts;
    this.amounts = rest;
    const grams = gramsFromInput(typed.weight, this.units());
    const count = typed.count === '' ? null : Math.max(0, Math.round(Number(typed.count))) || null;
    if (grams === null && count === null) return;
    try {
      await this.plantingsApi.logHarvest(this.gardenId, item.plantingId, {
        harvestedOn: item.dueOn,
        grams,
        count,
      });
    } catch {
      this.error.set('The harvest is recorded, but its amount was not saved. Add it on Plantings.');
    }
  }

  async dismiss(item: ClientReminderItem) {
    await this.mutate(item, 'dismiss');
  }

  /** Not a problem here, or `restore` to name the pest again (ADR 0047). */
  async ignorePest(pestId: string, restore = false) {
    this.error.set(null);
    try {
      const next = await this.api.ignorePest(this.gardenId, pestId, restore);
      this.list.set(next ? rainForDeviceDay(next) : next);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not change which pests are named; try when online'));
    }
  }

  private async mutate(item: ClientReminderItem, action: 'complete' | 'dismiss') {
    this.error.set(null);
    try {
      const body = { plantingId: item.plantingId, kind: item.kind, dueOn: item.dueOn };
      const next =
        action === 'complete'
          ? await this.api.complete(this.gardenId, body, item.intervalDays)
          : await this.api.dismiss(this.gardenId, body, item.intervalDays);
      this.list.set(next ? rainForDeviceDay(next) : next);
      return true;
    } catch (err) {
      this.error.set(errorMessage(err, 'Request failed'));
      return false;
    }
  }

  private async refresh() {
    this.loading.set(true);
    this.error.set(null);
    this.coldOffline.set(false);
    try {
      const [data, plantings] = await Promise.all([
        this.api.list(this.gardenId),
        this.plantingsApi.list(this.gardenId),
      ]);
      this.list.set(data ? rainForDeviceDay(data) : data);
      this.emptyGarden.set((plantings?.plantings.length ?? 0) === 0);
    } catch (err) {
      if (err instanceof RemindersColdOfflineError) {
        this.coldOffline.set(true);
        this.list.set(null);
      } else {
        this.error.set(errorMessage(err, 'Request failed'));
      }
    } finally {
      this.loading.set(false);
    }
  }
}

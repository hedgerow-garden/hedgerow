import { plantName } from '@hedgerow/shared-types';
import { formatDay, formatMonthDay } from '@hedgerow/web-shared-ui';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { overlapsThisWeek, suggestedPlannedOn } from '@hedgerow/planting-calendar/this-week';
import type {
  CalendarDto,
  CalendarEntryDto,
  FavoriteListItemDto,
  PlantSummaryDto,
  PlantType,
  PlantingDto,
  SeasonalWindowDto,
} from '@hedgerow/shared-types';
import { allowsPlant, PLANT_TYPES, type AreaKind } from '@hedgerow/shared-types';
import { FavoritesApiService } from '../favorites/favorites-api.service';
import { PlantPicker } from '../plants/plant-picker';
import { CalendarApiService } from './calendar-api.service';
import { SeasonPicker } from './season-picker';
import { PlantingsApiService } from './plantings-api.service';
import { GardensApiService } from './gardens-api.service';
import { errorMessage } from '@hedgerow/web-shared-data-access';
@Component({
  standalone: true,
  imports: [FormsModule, PlantPicker, RouterLink, SeasonPicker],
  styles: `
    .badge {
      margin-inline-start: 0.25rem;
    }
  `,
  template: `
    <h2>Planting calendar</h2>
    @if (calendar()?.currentSeasonYear; as current) {
      <og-season-picker
        [current]="current"
        [shown]="calendar()!.seasonYear ?? current"
        (picked)="pickSeason($event)"
      />
    }
    @if (error()) {
      <p class="error">{{ error() }}</p>
    }
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (!calendar()) {
      <p class="muted">Garden unavailable or not found.</p>
    } @else {
      @if (calendar(); as cal) {
        @if (!cal.windowsAvailable) {
          <p class="banner" role="status">
            Windows cannot be produced until both last frost and first frost dates are set. Plants
            on this calendar are still listed below.
          </p>
        }
        @if (cal.windowsAvailable && !cal.lastFrost) {
          <p class="muted">
            It rarely frosts here, so windows are the months warm and cool enough for each crop.
            Crops without temperature data have none.
          </p>
        }
        @if (canEdit()) {
          <og-plant-picker
            inputName="calendarSearch"
            searchLabel="Search catalog to add"
            placeholder="Search catalog to add"
            submitLabel="Search catalog"
            (results)="onCatalog($event)"
            (failed)="onSearchFailed($event)"
          >
            <button type="button" class="btn btn-secondary" (click)="loadFavorites()">
              Show favorites
            </button>
          </og-plant-picker>
          @if (catalogHits().length) {
            <ul class="card-list">
              @for (p of catalogHits(); track p.id) {
                <li class="row">
                  <span>{{ plantName(p) }}</span>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    [attr.aria-label]="'Add ' + plantName(p)"
                    (click)="add(p.id)"
                  >
                    Add
                  </button>
                </li>
              }
            </ul>
          }
          @if (favorites().length) {
            <h3>Your favorites</h3>
            <ul class="card-list">
              @for (f of favorites(); track f.favoriteId) {
                <li class="row">
                  <span>{{ plantName(f.plant) }}</span>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    [attr.aria-label]="'Add favorite ' + plantName(f.plant)"
                    (click)="add(f.plant.id)"
                  >
                    Add
                  </button>
                </li>
              }
            </ul>
          }
        }
        <div class="filters">
          <label>
            Type
            <select [(ngModel)]="typeFilter" name="plantTypeFilter">
              <option value="">All types</option>
              @for (t of types; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </label>
        </div>
        @if (visible().length === 0 && cal.entries.length === 0) {
          <p class="muted">
            Nothing planned or planted yet. Search the catalog to plan a crop: it goes on the plan,
            ready to place in a bed, and plants you put in your beds appear here too.
          </p>
        } @else if (visible().length === 0) {
          <p class="muted">No plants match this type.</p>
          <button type="button" class="btn btn-secondary" (click)="clearFilter()">
            Clear filter
          </button>
        } @else {
          <div class="card-list">
            @for (e of visible(); track e.plantId) {
              <article class="row" [class.this-week-row]="isThisWeek(e)">
                <div>
                  @if (isThisWeek(e)) {
                    <span class="this-week">This week</span>
                  }
                  <strong>{{ plantName(e) }}</strong>
                  <span class="muted"> · {{ e.plantType }}</span>
                  @if (e.status !== 'active') {
                    <span class="badge">No longer offered</span>
                  }
                  @if (e.zoneMismatch) {
                    <span class="badge">Zone mismatch</span>
                  }
                  <span class="badge">{{ e.planted ? 'Planted' : 'Planned' }}</span>
                  <p class="windows">
                    <span>Indoor {{ formatWindow(e.windows.indoorStart) }}</span>
                    <span>Sow {{ formatWindow(e.windows.outdoorSow) }}</span>
                    <span>Transplant {{ formatWindow(e.windows.transplant) }}</span>
                    @if (e.windows.fallSow) {
                      <span>Fall sow {{ formatWindow(e.windows.fallSow) }}</span>
                    }
                    <span>Harvest {{ formatWindow(e.windows.harvest) }}</span>
                  </p>
                </div>
                @if (canEdit() && inStartWindow(e)) {
                  @if (openPlanting(e.plantId); as planted) {
                    @if (!planted.bedId) {
                      <a class="btn btn-secondary" [routerLink]="['/gardens', gardenId, 'layout']">
                        Place in a bed
                      </a>
                    }
                  } @else {
                    <button type="button" class="btn btn-primary" (click)="record(e)">
                      Record planting
                    </button>
                  }
                }
                <!-- A crop picked for the season gets its Sow task once it has a date (ADR 0040). -->
                @if (canEdit()) {
                  @if (planFor(e); as suggestion) {
                    <button
                      type="button"
                      class="btn btn-secondary"
                      [attr.aria-label]="
                        'Plan ' + plantName(e) + ' for ' + formatDay(suggestion.on)
                      "
                      (click)="plan(suggestion.planting, suggestion.on)"
                    >
                      Plan for {{ formatDay(suggestion.on) }}
                    </button>
                  }
                }
                <!-- A planted crop leaves the calendar when its planting is removed. -->
                @if (canEdit() && !e.planted) {
                  <button
                    type="button"
                    class="btn btn-secondary"
                    [attr.aria-label]="'Remove ' + plantName(e)"
                    (click)="remove(e.plantId)"
                  >
                    Remove
                  </button>
                }
              </article>
            }
          </div>
        }
      }
    }
  `,
})
export class GardenCalendarPage implements OnInit {
  readonly plantName = plantName;
  private readonly api = inject(CalendarApiService);
  private readonly plantingsApi = inject(PlantingsApiService);
  private readonly gardensApi = inject(GardensApiService);
  private readonly favoritesApi = inject(FavoritesApiService);
  private readonly route = inject(ActivatedRoute);
  gardenId = '';
  calendar = signal<CalendarDto | null>(null);
  /** The next season, when it is the one shown (ADR 0040); null is the current one. */
  readonly season = signal<number | null>(null);
  readonly recorded = signal<PlantingDto[]>([]);
  loading = signal(true);
  error = signal('');
  typeFilter = '';
  types = PLANT_TYPES;
  readonly areaKinds = signal<AreaKind[]>(['vegetable']);
  catalogHits = signal<PlantSummaryDto[]>([]);
  favorites = signal<FavoriteListItemDto[]>([]);

  ngOnInit() {
    this.gardenId = this.route.snapshot.paramMap.get('id') ?? '';
    if (this.gardenId) void this.load();
  }

  canEdit() {
    const role = this.calendar()?.myRole;
    return role === 'owner' || role === 'collaborator';
  }

  visible(): CalendarEntryDto[] {
    const cal = this.calendar();
    if (!cal) return [];
    const today = new Date();
    const filtered = this.typeFilter
      ? cal.entries.filter((e) => e.plantType === (this.typeFilter as PlantType))
      : cal.entries;
    return [...filtered].sort((a, b) => compareEntries(a, b, today));
  }

  inStartWindow(entry: CalendarEntryDto): boolean {
    return overlapsThisWeek(
      [entry.windows.outdoorSow, entry.windows.transplant, entry.windows.fallSow],
      new Date(),
    );
  }

  openPlanting(plantId: string): PlantingDto | null {
    return (
      this.recorded().find((planting) => planting.plantId === plantId && !planting.harvestedOn) ??
      null
    );
  }

  readonly formatDay = formatDay;

  /**
   * A crop picked for the season with no date yet, and the day to plan it
   * for: today in an open start window, else the next one's first day.
   */
  planFor(entry: CalendarEntryDto): { planting: PlantingDto; on: string } | null {
    const planting = this.recorded().find(
      (p) => p.plantId === entry.plantId && !p.plantedOn && !p.plannedOn && !p.harvestedOn,
    );
    if (!planting) return null;
    const season = this.calendar()?.seasonYear ?? new Date().getFullYear();
    const on = suggestedPlannedOn(entry.windows, planting.startMethod, season, new Date());
    return on ? { planting, on } : null;
  }

  async plan(planting: PlantingDto, on: string) {
    this.error.set('');
    try {
      await this.plantingsApi.update(this.gardenId, planting.id, { plannedOn: on });
      await this.load();
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not update calendar'));
    }
  }

  async record(entry: CalendarEntryDto) {
    this.error.set('');
    try {
      await this.plantingsApi.create(this.gardenId, {
        plantId: entry.plantId,
        plantedOn: localIso(),
        startMethod: 'direct_seed',
      });
      await this.load();
    } catch {
      this.error.set('Could not record planting');
    }
  }

  isThisWeek(entry: CalendarEntryDto): boolean {
    return overlapsThisWeek(startWindows(entry), new Date());
  }

  formatWindow(window: SeasonalWindowDto | null): string {
    if (!window) return 'unavailable';
    const a = formatMonthDay(window.earliest);
    const b = formatMonthDay(window.latest);
    return a === b ? a : `${a} – ${b}`;
  }

  clearFilter() {
    this.typeFilter = '';
  }

  async load() {
    this.loading.set(true);
    this.error.set('');
    const [calendar, plantings, areas] = await Promise.all([
      this.api.get(this.gardenId, 1, 100, this.season()),
      this.plantingsApi.list(this.gardenId, this.season()).catch(() => null),
      this.gardensApi.areas(this.gardenId).catch(() => []),
    ]);
    this.calendar.set(calendar);
    this.recorded.set(plantings?.plantings ?? []);
    this.areaKinds.set(['vegetable', ...areas.map((area) => area.kind)]);
    this.loading.set(false);
  }

  onCatalog(items: PlantSummaryDto[]) {
    this.error.set('');
    // A property takes a plant when one of its areas does.
    this.catalogHits.set(
      items.filter((plant) => this.areaKinds().some((area) => allowsPlant(area, plant.plantType))),
    );
  }

  onSearchFailed(err: unknown) {
    this.error.set(errorMessage(err, 'Could not update calendar'));
  }

  /** Shows the next season, to plan it, or this one again. */
  async pickSeason(year: number) {
    this.season.set(year === this.calendar()?.currentSeasonYear ? null : year);
    await this.load();
  }

  async loadFavorites() {
    this.error.set('');
    const page = await this.favoritesApi.list();
    this.favorites.set(page.items);
  }

  async add(plantId: string) {
    this.error.set('');
    try {
      // Planned in the season shown, ready to place in a bed (ADR 0040).
      const calendar = await this.api.add(this.gardenId, {
        plantId,
        seasonYear: this.season() ?? undefined,
      });
      this.calendar.set(calendar);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not update calendar'));
    }
  }

  async remove(plantId: string) {
    this.error.set('');
    try {
      await this.api.remove(this.gardenId, plantId, this.season());
      await this.load();
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not update calendar'));
    }
  }
}

function localIso(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function compareEntries(a: CalendarEntryDto, b: CalendarEntryDto, today: Date): number {
  const ae = overlapsThisWeek(startWindows(a), today) ? 0 : 1;
  const be = overlapsThisWeek(startWindows(b), today) ? 0 : 1;
  if (ae !== be) return ae - be;
  const an = nextStartKey(a, today);
  const bn = nextStartKey(b, today);
  if (an !== bn) return an - bn;
  return a.commonName.localeCompare(b.commonName);
}

/** Every window that starts a crop: indoors, sown, transplanted, or sown again for fall. */
function startWindows(entry: CalendarEntryDto): Array<SeasonalWindowDto | null> {
  const w = entry.windows;
  return [w.indoorStart, w.outdoorSow, w.transplant, w.fallSow];
}

function nextStartKey(entry: CalendarEntryDto, today: Date): number {
  const windows = startWindows(entry).filter((w): w is SeasonalWindowDto => w != null);
  if (!windows.length) return Number.POSITIVE_INFINITY;
  const todayKey = mdKey({ month: today.getMonth() + 1, day: today.getDate() });
  const keys = windows.map((w) => mdKey(w.earliest));
  const upcoming = keys.filter((k) => k >= todayKey);
  return upcoming.length ? Math.min(...upcoming) : Math.min(...keys) + 1300;
}

function mdKey(md: { month: number; day: number }): number {
  return md.month * 100 + md.day;
}

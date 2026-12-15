import { formatMonthDay, formatMonthName } from '@hedgerow/web-ui';
import { Component, OnDestroy, OnInit, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { snapHalfFoot } from '@hedgerow/garden-layout';
import {
  convertLength,
  formatTemperature,
  inchesFromInput,
  lengthInput,
  lengthStep,
  lengthUnit,
} from '@hedgerow/units';
import { embedMapReachable, embedMapUrl } from '@hedgerow/garden-place/embed-map';
import type { GardenDetailDto, PlaceCandidateDto, Units } from '@hedgerow/shared-types';
import { AuthApiService } from '../auth/auth-api.service';
import { NoticeService } from '../ui/notice.service';
import { CalendarFeedSection } from './calendar-feed.section';
import { GardenDangerSection } from './garden-danger.section';
import { GardenMembersSection } from './garden-members.section';
import { GardenSeasonSection } from './garden-season.section';
import { GardensApiService, OnlineRequiredError } from './gardens-api.service';
import { PlannerDraftService } from './planner-draft.service';
import { errorMessage } from '../ui/error-message';
@Component({
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    GardenSeasonSection,
    GardenMembersSection,
    GardenDangerSection,
    CalendarFeedSection,
  ],
  template: `
    @if (garden(); as g) {
      <header class="page-head">
        <div>
          <h2>{{ g.name }}</h2>
          <p class="muted">You are {{ g.myRole }} of this garden.</p>
        </div>
      </header>
      <nav class="settings-nav" aria-label="Settings sections">
        @for (s of sections; track s.id) {
          <a [routerLink]="[]" [fragment]="s.id">{{ s.label }}</a>
        }
      </nav>
      <form class="stack" (ngSubmit)="save()">
        <section id="property" class="stack settings-section" aria-labelledby="property-heading">
          <h3 id="property-heading">Property</h3>
          <label>
            Name
            <input [(ngModel)]="name" name="name" [disabled]="!canEdit()" />
          </label>
          <label>
            Notes
            <textarea [(ngModel)]="notes" name="notes" rows="3" [disabled]="!canEdit()"></textarea>
          </label>
          <label>
            Length ({{ lengthUnit(units()) }})
            <input
              type="number"
              [min]="lengthStep(units())"
              [step]="lengthStep(units())"
              name="gardenLength"
              [(ngModel)]="lengthValue"
              [disabled]="!canEdit()"
              required
            />
          </label>
          <label>
            Width ({{ lengthUnit(units()) }})
            <input
              type="number"
              [min]="lengthStep(units())"
              [step]="lengthStep(units())"
              name="gardenWidth"
              [(ngModel)]="widthValue"
              [disabled]="!canEdit()"
              required
            />
          </label>
        </section>
        <section id="climate" class="stack settings-section" aria-labelledby="climate-heading">
          <h3 id="climate-heading">Location &amp; climate</h3>
          <p class="muted">
            Choosing an address fills in the zone, frost dates, and monthly temperatures from 30
            years of weather there. Change them below if your garden differs.
          </p>
          <div>
            <h4>Address</h4>
            <p>{{ g.place?.formattedAddress || 'No address is set' }}</p>
            @if (canEdit()) {
              <input [(ngModel)]="addressQuery" name="gardenAddress" placeholder="Garden address" />
              <button
                type="button"
                class="btn btn-secondary"
                (click)="lookup()"
                [disabled]="lookingUp()"
              >
                Look up address
              </button>
            }
            @if (lookupError()) {
              <p class="error">{{ lookupError() }}</p>
            }
            @if (truncated()) {
              <p>Type a more specific address.</p>
            }
            @for (candidate of candidates(); track candidate.placeId) {
              @if (canEdit()) {
                <button type="button" class="btn btn-secondary" (click)="choose(candidate)">
                  {{ candidate.formattedAddress }}
                </button>
              }
            }
            @if (mapSrc(); as src) {
              <iframe
                class="garden-map"
                style="width: 100%; height: 220px; border: 0"
                [src]="src"
                title="Garden map"
                (error)="onMapError()"
              ></iframe>
            }
            @if (mapUnavailable()) {
              <p>The map is unavailable.</p>
            }
            @if (seasonNotice()) {
              <p>{{ seasonNotice() }}</p>
            }
            @if (canEdit() && g.place && !pending()) {
              <button
                type="button"
                class="btn btn-secondary"
                (click)="useAddressClimate()"
                [attr.aria-busy]="notices.busyMap().has('save-garden') || null"
                [disabled]="notices.busyMap().has('save-garden')"
              >
                Use this address's climate
              </button>
            }
          </div>
          <label>
            Hardiness zone
            <select
              name="zone"
              [ngModel]="emptyIfNull(zone)"
              (ngModelChange)="zone = toOptionalNumber($event)"
              [disabled]="!canEdit()"
            >
              <option value="">Not set</option>
              @for (z of zones; track z) {
                <option [value]="z">Zone {{ z }}</option>
              }
            </select>
          </label>
          @if (g.monthlyMeanC?.length === 12) {
            <p class="muted">
              Monthly average temperature: coldest {{ formatTemperature(coldest(g), units()) }},
              warmest {{ formatTemperature(warmest(g), units()) }}.
            </p>
          }
          @if (g.frostRisk; as risk) {
            <p class="muted">
              From 30 years of weather: frost after
              {{ formatMonthDay(risk.lateLastFrost) }} comes in 1 spring in 10, and frost before
              {{ formatMonthDay(risk.earlyFirstFrost) }} in 1 autumn in 10. For tender crops, plan
              around these dates instead of the median ones.
            </p>
          }
          @if (g.frostFree && !lastMonth && !firstMonth) {
            <p class="muted">
              It rarely frosts here, so sowing times follow the monthly temperatures. Set frost
              dates only if you get frost.
            </p>
          }
          <fieldset class="filters">
            <legend>Last frost (spring)</legend>
            @if (!g.lastFrost && !lastMonth) {
              <span class="muted">Not set</span>
            }
            <select
              name="lastMonth"
              aria-label="Last frost month"
              [ngModel]="emptyIfNull(lastMonth)"
              (ngModelChange)="lastMonth = toOptionalNumber($event)"
              [disabled]="!canEdit()"
            >
              <option value="">Month</option>
              @for (m of months; track m.value) {
                <option [value]="m.value">{{ m.label }}</option>
              }
            </select>
            <input
              type="number"
              min="1"
              max="31"
              [(ngModel)]="lastDay"
              name="lastDay"
              aria-label="Last frost day"
              placeholder="Day"
              [disabled]="!canEdit()"
            />
          </fieldset>
          <fieldset class="filters">
            <legend>First frost (fall)</legend>
            @if (!g.firstFrost && !firstMonth) {
              <span class="muted">Not set</span>
            }
            <select
              name="firstMonth"
              aria-label="First frost month"
              [ngModel]="emptyIfNull(firstMonth)"
              (ngModelChange)="firstMonth = toOptionalNumber($event)"
              [disabled]="!canEdit()"
            >
              <option value="">Month</option>
              @for (m of months; track m.value) {
                <option [value]="m.value">{{ m.label }}</option>
              }
            </select>
            <input
              type="number"
              min="1"
              max="31"
              [(ngModel)]="firstDay"
              name="firstDay"
              aria-label="First frost day"
              placeholder="Day"
              [disabled]="!canEdit()"
            />
          </fieldset>
        </section>
        @if (canEdit()) {
          <button
            type="submit"
            class="btn btn-primary"
            [attr.aria-busy]="notices.busyMap().has('save-garden') || null"
            [disabled]="notices.busyMap().has('save-garden') || !canSave()"
          >
            Save garden
          </button>
        }
      </form>

      <section id="members" class="settings-section" aria-label="Members">
        <og-garden-members [garden]="g" (changed)="load(g.id)" />
      </section>
      <section id="seasons" class="settings-section" aria-label="Seasons">
        <og-garden-season [gardenId]="g.id" [canEdit]="canEdit()" />
      </section>
      <section id="export" class="settings-section" aria-labelledby="export-heading">
        <h3 id="export-heading">Export</h3>
        <p class="muted">Spreadsheets of every season's plantings and harvests, as CSV.</p>
        <div class="filters">
          <a class="btn btn-secondary" download [href]="exportUrl(g.id, 'plantings.csv')">
            Download plantings
          </a>
          <a class="btn btn-secondary" download [href]="exportUrl(g.id, 'harvests.csv')">
            Download harvests
          </a>
        </div>
        <p class="muted">
          A backup holds the whole property in one file. Restore it from Properties, here or on
          another Hedgerow, as a new property of your own.
        </p>
        <div class="filters">
          <a class="btn btn-secondary" download [href]="exportUrl(g.id, 'backup.json')">
            Download backup
          </a>
        </div>
        <og-calendar-feed [gardenId]="g.id" />
      </section>
      <section id="danger" class="settings-section" aria-labelledby="danger-heading">
        <h3 id="danger-heading">{{ g.myRole === 'owner' ? 'Delete' : 'Leave' }} this property</h3>
        <og-garden-danger [garden]="g" />
      </section>
    } @else if (loading()) {
      <p class="muted">Loading…</p>
    } @else {
      <p class="muted">Garden unavailable offline or not found.</p>
    }
  `,
})
export class GardenDetailPage implements OnInit, OnDestroy {
  private readonly api = inject(GardensApiService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly auth = inject(AuthApiService);
  private readonly planner = inject(PlannerDraftService);
  readonly notices = inject(NoticeService);
  readonly formatMonthDay = formatMonthDay;
  private readonly route = inject(ActivatedRoute);
  garden = signal<GardenDetailDto | null>(null);
  loading = signal(true);
  name = '';
  notes = '';
  readonly lengthUnit = lengthUnit;
  readonly units = this.auth.units;
  readonly formatTemperature = formatTemperature;

  coldest(g: GardenDetailDto): number {
    return Math.min(...(g.monthlyMeanC ?? [0]));
  }

  warmest(g: GardenDetailDto): number {
    return Math.max(...(g.monthlyMeanC ?? [0]));
  }
  readonly lengthStep = lengthStep;
  /** Units the size fields are typed in; a switch converts what is typed. */
  sizeUnits: Units = this.auth.units();
  lengthValue = 20;
  widthValue = 10;
  private readonly followUnits = effect(() => {
    const units = this.auth.units();
    untracked(() => {
      if (units === this.sizeUnits) return;
      this.lengthValue = convertLength(this.lengthValue, this.sizeUnits, units);
      this.widthValue = convertLength(this.widthValue, this.sizeUnits, units);
      this.sizeUnits = units;
    });
  });
  zone: number | null = null;
  lastMonth: number | null = null;
  lastDay: number | null = null;
  firstMonth: number | null = null;
  firstDay: number | null = null;
  addressQuery = '';
  readonly candidates = signal<PlaceCandidateDto[]>([]);
  readonly truncated = signal(false);
  readonly pending = signal<PlaceCandidateDto | null>(null);
  readonly mapSrc = signal<SafeResourceUrl | null>(null);
  readonly mapReady = signal(false);
  readonly mapFailed = signal(false);
  readonly lookingUp = signal(false);
  readonly lookupError = signal('');
  readonly seasonNotice = signal<string | null>(null);
  zones = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  /** A download of the property's plantings, harvests, or whole backup (#301). */
  exportUrl(gardenId: string, file: 'plantings.csv' | 'harvests.csv' | 'backup.json'): string {
    return `/api/gardens/${encodeURIComponent(gardenId)}/export/${file}`;
  }

  /** The page's sections, for the links at the top. */
  readonly sections = [
    { id: 'property', label: 'Property' },
    { id: 'climate', label: 'Location & climate' },
    { id: 'members', label: 'Members' },
    { id: 'seasons', label: 'Seasons' },
    { id: 'export', label: 'Export' },
    { id: 'danger', label: 'Leave or delete' },
  ];
  /** Month names in the app's language; the saved value stays 1–12. */
  months = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: formatMonthName(i + 1) }));
  private mapGen = 0;
  private mapWatch: ReturnType<typeof setTimeout> | null = null;

  ngOnInit() {
    this.planner.discard();
    const id = this.route.snapshot.paramMap.get('id');
    if (id) void this.load(id);
  }

  ngOnDestroy() {
    this.clearMapWatch();
  }

  canSave(): boolean {
    if (!this.pending()) return true;
    return this.mapReady() && !this.mapFailed() && !this.truncated();
  }

  mapUnavailable(): boolean {
    const hasPlace = this.pending() != null || this.garden()?.place != null;
    if (!hasPlace) return false;
    return this.mapFailed();
  }

  async lookup() {
    this.lookupError.set('');
    this.seasonNotice.set(null);
    this.candidates.set([]);
    this.pending.set(null);
    this.truncated.set(false);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lookupError.set(new OnlineRequiredError().message);
      this.refreshMap();
      return;
    }
    this.lookingUp.set(true);
    try {
      const result = await this.api.lookupPlace(this.addressQuery);
      this.candidates.set(result.candidates);
      this.truncated.set(result.truncated);
      const [only] = result.candidates;
      if (only && result.candidates.length === 1 && !result.truncated) this.choose(only);
      else this.refreshMap();
    } catch (err) {
      this.lookupError.set(errorMessage(err, 'Could not update garden'));
      this.refreshMap();
    } finally {
      this.lookingUp.set(false);
    }
  }

  choose(candidate: PlaceCandidateDto) {
    this.pending.set(candidate);
    this.refreshMap();
  }

  onMapError() {
    this.clearMapWatch();
    this.mapFailed.set(true);
    this.mapReady.set(false);
  }

  private refreshMap() {
    this.clearMapWatch();
    const pending = this.pending();
    const point = pending ?? this.garden()?.place ?? null;
    this.mapReady.set(false);
    this.mapFailed.set(false);
    if (!point || (pending != null && this.truncated())) {
      this.mapSrc.set(null);
      return;
    }
    const url = embedMapUrl(point.latitude, point.longitude);
    // Safe: embedMapUrl builds a fixed-origin URL from two numbers.
    // eslint-disable-next-line sonarjs/no-angular-bypass-sanitization
    this.mapSrc.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
    this.watchMap(url);
  }

  /** ponytail: iframe load also fires when the embed is aborted, and the parent cannot read that document. A no-cors fetch is the failure signal. Upgrade path is a load event that only fires for a finished document. */
  private watchMap(url: string) {
    this.clearMapWatch();
    const gen = this.mapGen;
    this.mapWatch = setTimeout(() => {
      if (gen === this.mapGen) this.onMapError();
    }, 3000);
    void embedMapReachable(url).then((ok) => {
      if (gen !== this.mapGen) return;
      if (!ok) {
        this.onMapError();
        return;
      }
      this.clearMapWatch();
      this.mapFailed.set(false);
      this.mapReady.set(true);
    });
  }

  private clearMapWatch() {
    this.mapGen++;
    if (this.mapWatch == null) return;
    clearTimeout(this.mapWatch);
    this.mapWatch = null;
  }

  canEdit() {
    const role = this.garden()?.myRole;
    return role === 'owner' || role === 'collaborator';
  }

  async load(id: string) {
    this.loading.set(true);
    const detail = await this.api.detail(id);
    this.garden.set(detail);
    if (detail) this.applyForm(detail);
    this.pending.set(null);
    this.candidates.set([]);
    this.truncated.set(false);
    this.refreshMap();
    this.loading.set(false);
  }

  async save() {
    const g = this.garden();
    const pending = this.pending();
    if (!g || (pending && !this.canSave())) return;
    await this.notices.run('save-garden', async () => {
      try {
        const updated = await this.api.patch(g.id, {
          name: this.name,
          notes: this.notes.trim() ? this.notes : null,
          hardinessZone: pending ? undefined : this.zone,
          lastFrost: pending ? undefined : toFrost(this.lastMonth, this.lastDay),
          firstFrost: pending ? undefined : toFrost(this.firstMonth, this.firstDay),
          lengthInches: Math.max(
            6,
            snapHalfFoot(inchesFromInput(this.lengthValue, this.sizeUnits)),
          ),
          widthInches: Math.max(6, snapHalfFoot(inchesFromInput(this.widthValue, this.sizeUnits))),
          ...(pending ? { place: pending } : {}),
        });
        this.garden.set(updated);
        this.applyForm(updated);
        this.pending.set(null);
        this.candidates.set([]);
        this.addressQuery = '';
        this.seasonNotice.set(updated.seasonNotice);
        this.refreshMap();
        this.notices.success(updated.seasonNotice ?? 'Garden saved');
      } catch (err) {
        this.notices.error(errorMessage(err, 'Could not update garden'));
      }
    });
  }

  /**
   * Fills the zone, frost dates, and monthly temperatures in again from the
   * saved address, replacing any changed by hand.
   */
  async useAddressClimate() {
    const g = this.garden();
    if (!g?.place) return;
    const place = g.place;
    await this.notices.run('save-garden', async () => {
      try {
        const updated = await this.api.patch(g.id, { place });
        this.garden.set(updated);
        this.applyForm(updated);
        this.seasonNotice.set(updated.seasonNotice);
        this.notices.success(updated.seasonNotice ?? 'Climate filled in from the address');
      } catch (err) {
        this.notices.error(errorMessage(err, 'Could not update garden'));
      }
    });
  }

  emptyIfNull(value: number | null): string {
    return value == null ? '' : String(value);
  }

  toOptionalNumber(value: string): number | null {
    return value === '' ? null : Number(value);
  }

  private applyForm(g: GardenDetailDto) {
    this.name = g.name;
    this.notes = g.notes ?? '';
    this.sizeUnits = this.auth.units();
    this.lengthValue = lengthInput(g.lengthInches ?? 240, this.sizeUnits);
    this.widthValue = lengthInput(g.widthInches ?? 120, this.sizeUnits);
    this.zone = g.hardinessZone;
    this.lastMonth = g.lastFrost?.month ?? null;
    this.lastDay = g.lastFrost?.day ?? null;
    this.firstMonth = g.firstFrost?.month ?? null;
    this.firstDay = g.firstFrost?.day ?? null;
  }
}

function toFrost(month: number | null, day: number | null) {
  if (month == null && (day == null || Number.isNaN(Number(day)))) return null;
  if (month == null || day == null) return null;
  return { month: Number(month), day: Number(day) };
}

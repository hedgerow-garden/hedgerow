import { Component, OnDestroy, OnInit, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { planOutlineFrame, snapHalfFoot } from '@hedgerow/garden-layout';
import {
  convertLength,
  inchesFromInput,
  lengthInput,
  lengthStep,
  lengthUnit,
} from '@hedgerow/units';
import { embedMapReachable, embedMapUrl } from '@hedgerow/garden-place/embed-map';
import type {
  GardenSummaryDto,
  PlaceCandidateDto,
  TodayTaskDto,
  Units,
} from '@hedgerow/shared-types';
import { AuthApiService, errorMessage } from '@hedgerow/web-shared-data-access';
import { GardensApiService, OnlineRequiredError } from '@hedgerow/web-gardens-data-access';
import { EmptyState, NoticeService } from '@hedgerow/web-shared-ui';
import { nextTaskByGarden } from '@hedgerow/web-today-util';
import { localIso } from '@hedgerow/web-shared-util';
import { PlacePin } from './place-pin';
import { RestoreBackup } from './restore-backup';

@Component({
  standalone: true,
  imports: [FormsModule, RouterLink, EmptyState, PlacePin, RestoreBackup],
  template: `
    <h2>Properties</h2>
    @if (error()) {
      <p class="error">{{ error() }}</p>
    }
    @if (!loading()) {
      <p class="filters">
        @if (items().length > 0 && !creating()) {
          <button type="button" class="btn btn-secondary" (click)="creating.set(true)">
            New property
          </button>
        }
        <og-restore-backup />
      </p>
    }
    @if ((!loading() && items().length === 0) || creating()) {
      <form class="filters card" (ngSubmit)="create()">
        <input [(ngModel)]="name" name="gardenName" placeholder="Property name" required />
        <label>
          Length ({{ lengthUnit(units()) }})
          <input
            type="number"
            [min]="lengthStep(units())"
            [step]="lengthStep(units())"
            name="gardenLength"
            [(ngModel)]="lengthValue"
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
            required
          />
        </label>
        <input [(ngModel)]="notes" name="gardenNotes" placeholder="Notes (optional)" />
        <input [(ngModel)]="addressQuery" name="gardenAddress" placeholder="Garden address" />
        <button type="button" class="btn btn-secondary" (click)="lookup()" [disabled]="lookingUp()">
          Look up address
        </button>
        @if (lookupError()) {
          <p class="error">{{ lookupError() }}</p>
        }
        @if (truncated()) {
          <p>Type a more specific address.</p>
        }
        @for (candidate of candidates(); track candidate.placeId) {
          <button type="button" class="btn btn-secondary" (click)="choose(candidate)">
            {{ candidate.formattedAddress }}
          </button>
        }
        @if (pinning()) {
          <og-place-pin (picked)="pinned($event)" (cancelled)="pinning.set(false)" />
        } @else if (noPlace()) {
          <p>
            Without a location, the zone, frost dates, and weather cannot be looked up. Enter the
            zone and frost dates on the property's page, or add a location there later.
          </p>
          <p>
            <button type="button" class="btn btn-secondary" (click)="noPlace.set(false)">
              Add a location after all
            </button>
          </p>
        } @else if (!selected()) {
          <p class="muted">Can't find your address?</p>
          <p>
            <button type="button" class="btn btn-secondary" (click)="startPin()">
              Pin it on a map
            </button>
            <button type="button" class="btn btn-secondary" (click)="skipPlace()">
              Create it without a location
            </button>
          </p>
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
        <button
          type="submit"
          class="btn btn-primary"
          [attr.aria-busy]="notices.busyMap().has('create-garden') || null"
          [disabled]="notices.busyMap().has('create-garden') || !canCreate()"
        >
          Create property
        </button>
      </form>
    }
    @if (setUpId(); as id) {
      <section class="card stack" aria-labelledby="setup-heading">
        <h3 id="setup-heading">Next: set up your new property</h3>
        <p>Check its climate, pick a few easy crops, and add a first bed.</p>
        <p>
          <button type="button" class="btn btn-primary" (click)="startSetup(id)">
            Start setup
          </button>
        </p>
      </section>
    }
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (items().length === 0) {
      <og-empty-state title="No properties yet" [body]="emptyBody()" />
    } @else {
      <div class="card-list">
        @for (g of items(); track g.id) {
          <a class="garden-card" [routerLink]="['/gardens', g.id, 'layout']">
            <span class="garden-card-header">
              <strong>{{ g.name }}</strong>
              <span class="role">{{ g.myRole }}</span>
            </span>
            @if (g.plan; as plan) {
              <svg
                class="garden-thumb"
                [attr.viewBox]="thumbViewBox(plan)"
                preserveAspectRatio="xMidYMid meet"
                aria-hidden="true"
              >
                <rect
                  class="garden-thumb-plot"
                  x="0"
                  y="0"
                  [attr.width]="plan.lengthInches"
                  [attr.height]="plan.widthInches"
                />
                @for (b of plan.beds; track $index) {
                  <rect
                    class="garden-thumb-bed"
                    [attr.x]="b.x"
                    [attr.y]="b.y"
                    [attr.width]="b.w"
                    [attr.height]="b.h"
                  />
                }
              </svg>
            }
            <span class="garden-facts">
              <span>{{ g.bedCount }} {{ g.bedCount === 1 ? 'bed' : 'beds' }}</span>
              <span
                >{{ g.placementCount }} {{ g.placementCount === 1 ? 'plant' : 'plants' }} in
                beds</span
              >
              <span>
                @if (g.hardinessZone != null) {
                  Zone {{ g.hardinessZone }}
                } @else {
                  Zone not set
                }
              </span>
              @if (g.overdueCount) {
                <span>{{ g.overdueCount }} overdue</span>
              }
              @if (g.thisWeekCount) {
                <span>{{ g.thisWeekCount }} this week</span>
              }
            </span>
            @if (nextTasks().get(g.id); as task) {
              <span class="garden-next">
                {{ nextLabel(task) }}: {{ task.title }}
                @if (task.bedName) {
                  · {{ task.bedName }}
                }
              </span>
            }
          </a>
        }
      </div>
    }
  `,
})
export class GardenListPage implements OnInit, OnDestroy {
  private readonly api = inject(GardensApiService);
  private readonly sanitizer = inject(DomSanitizer);
  readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  /** The household's first property, just created: offer its guided setup. */
  readonly setUpId = signal<string | null>(null);
  name = '';
  notes = '';
  addressQuery = '';
  readonly units = inject(AuthApiService).units;
  readonly lengthUnit = lengthUnit;
  readonly lengthStep = lengthStep;
  /** Units the size fields are typed in; a switch converts what is typed. */
  sizeUnits: Units = this.units();
  /** Property size as typed (20 × 10 ft to start). */
  lengthValue = lengthInput(240, this.sizeUnits);
  widthValue = lengthInput(120, this.sizeUnits);
  private readonly followUnits = effect(() => {
    const units = this.units();
    untracked(() => {
      if (units === this.sizeUnits) return;
      this.lengthValue = convertLength(this.lengthValue, this.sizeUnits, units);
      this.widthValue = convertLength(this.widthValue, this.sizeUnits, units);
      this.sizeUnits = units;
    });
  });
  readonly candidates = signal<PlaceCandidateDto[]>([]);
  readonly truncated = signal(false);
  readonly selected = signal<PlaceCandidateDto | null>(null);
  readonly mapSrc = signal<SafeResourceUrl | null>(null);
  readonly mapReady = signal(false);
  readonly mapFailed = signal(false);
  readonly lookingUp = signal(false);
  readonly lookupError = signal('');
  /** The pin map is open, for an address the lookup cannot find. */
  readonly pinning = signal(false);
  /** The household chose to create the property without a location. */
  readonly noPlace = signal(false);
  items = signal<GardenSummaryDto[]>([]);
  /** Each property's most urgent task from Today, for its card. */
  nextTasks = signal(new Map<string, TodayTaskDto>());
  readonly creating = signal(false);
  loading = signal(true);
  error = signal('');
  private loadGen = 0;
  private mapGen = 0;
  private mapWatch: ReturnType<typeof setTimeout> | null = null;

  ngOnInit() {
    void this.load();
  }

  ngOnDestroy() {
    this.clearMapWatch();
  }

  canCreate(): boolean {
    if (this.noPlace()) return true;
    return this.selected() != null && this.mapReady() && !this.mapFailed() && !this.truncated();
  }

  startPin() {
    this.lookupError.set('');
    this.pinning.set(true);
  }

  /** A property with no location (#506): the household types its zone and frost dates. */
  skipPlace() {
    this.lookupError.set('');
    this.candidates.set([]);
    this.noPlace.set(true);
  }

  /** A pinned spot is confirmed the same way as a found address: on the map. */
  pinned(place: PlaceCandidateDto) {
    this.pinning.set(false);
    this.candidates.set([]);
    this.truncated.set(false);
    this.choose(place);
  }

  mapUnavailable(): boolean {
    return this.selected() != null && this.mapFailed();
  }

  async lookup() {
    this.lookupError.set('');
    this.noPlace.set(false);
    this.pinning.set(false);
    this.candidates.set([]);
    this.selected.set(null);
    this.truncated.set(false);
    this.clearMap();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lookupError.set(new OnlineRequiredError().message);
      return;
    }
    this.lookingUp.set(true);
    try {
      const result = await this.api.lookupPlace(this.addressQuery);
      this.candidates.set(result.candidates);
      this.truncated.set(result.truncated);
      const [only] = result.candidates;
      if (only && result.candidates.length === 1 && !result.truncated) this.choose(only);
    } catch (err) {
      this.lookupError.set(errorMessage(err, 'Could not save garden'));
    } finally {
      this.lookingUp.set(false);
    }
  }

  choose(candidate: PlaceCandidateDto) {
    this.selected.set(candidate);
    this.clearMap();
    if (this.truncated()) return;
    const url = embedMapUrl(candidate.latitude, candidate.longitude);
    // Safe: embedMapUrl builds a fixed-origin URL from two numbers.
    // eslint-disable-next-line sonarjs/no-angular-bypass-sanitization
    this.mapSrc.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
    this.watchMap(url);
  }

  onMapError() {
    this.clearMapWatch();
    this.mapFailed.set(true);
    this.mapReady.set(false);
  }

  private clearMap() {
    this.clearMapWatch();
    this.mapSrc.set(null);
    this.mapReady.set(false);
    this.mapFailed.set(false);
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

  startSetup(id: string) {
    void this.router.navigate(['/gardens', id, 'welcome']);
  }

  emptyBody() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return new OnlineRequiredError().message;
    }
    return 'Create one to start planning with your household.';
  }

  thumbViewBox(plan: NonNullable<GardenSummaryDto['plan']>): string {
    const f = planOutlineFrame(plan);
    return `${f.x} ${f.y} ${f.w} ${f.h}`;
  }

  nextLabel(task: TodayTaskDto): string {
    return task.kind === 'overdue' ? 'Overdue' : task.kind === 'dueToday' ? 'Today' : 'This week';
  }

  async load() {
    const gen = ++this.loadGen;
    this.loading.set(true);
    const page = await this.api.listAll();
    if (gen !== this.loadGen) return;
    // The list shows as soon as it arrives; Today's counts fill in after it,
    // so a slow Today never holds the properties back (#416).
    const withTodayCounts = (counts: Map<string, { overdue: number; thisWeek: number }>) =>
      page.items.map((garden) => {
        const count = counts.get(garden.id);
        return withCounts({
          ...garden,
          overdueCount: count?.overdue ?? 0,
          thisWeekCount: count?.thisWeek ?? 0,
        });
      });
    this.items.set(withTodayCounts(new Map()));
    this.loading.set(false);
    try {
      const today = await this.api.today(localIso());
      if (gen !== this.loadGen) return;
      this.items.set(withTodayCounts(new Map(today.gardens.map((garden) => [garden.id, garden]))));
      this.nextTasks.set(nextTaskByGarden(today.tasks));
    } catch {
      /* the counts are optional on the property cards */
    }
  }

  async create() {
    const place = this.noPlace() ? null : this.selected();
    if (!this.canCreate()) return;
    this.error.set('');
    const first = this.items().length === 0;
    await this.notices.run('create-garden', async () => {
      try {
        const created = await this.api.create({
          name: this.name,
          notes: this.notes.trim() ? this.notes : null,
          lengthInches: gardenInches(this.lengthValue, this.sizeUnits),
          widthInches: gardenInches(this.widthValue, this.sizeUnits),
          ...(place ? { place } : {}),
        });
        this.name = '';
        this.notes = '';
        this.addressQuery = '';
        this.candidates.set([]);
        this.selected.set(null);
        this.truncated.set(false);
        this.noPlace.set(false);
        this.pinning.set(false);
        this.clearMap();
        this.sizeUnits = this.units();
        this.lengthValue = lengthInput(240, this.sizeUnits);
        this.widthValue = lengthInput(120, this.sizeUnits);
        this.loadGen++;
        this.items.update((list) => [
          // A new property has no beds yet; its card still shows its outline.
          withCounts({
            ...created,
            plan: {
              lengthInches: created.lengthInches,
              widthInches: created.widthInches,
              beds: [],
            },
          }),
          ...list.filter((g) => g.id !== created.id),
        ]);
        this.creating.set(false);
        this.loading.set(false);
        this.setUpId.set(first ? created.id : null);
        this.notices.success(
          created.seasonNotice ? `Garden created. ${created.seasonNotice}` : 'Garden created',
        );
      } catch (err) {
        this.notices.error(errorMessage(err, 'Could not save garden'));
      }
    });
  }
}

function gardenInches(value: number, units: Units): number {
  return Math.max(6, snapHalfFoot(inchesFromInput(value, units)));
}

function withCounts(g: GardenSummaryDto): GardenSummaryDto {
  return {
    ...g,
    bedCount: g.bedCount ?? 0,
    placementCount: g.placementCount ?? 0,
  };
}

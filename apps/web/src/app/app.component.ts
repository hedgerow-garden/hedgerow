import { Component, HostListener, computed, inject, signal } from '@angular/core';
import {
  NavigationEnd,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs/operators';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { OpenPlanner, staysOnPlanner } from '@hedgerow/web-planner-data-access';
import { NoticeHost, NoticeService } from '@hedgerow/web-shared-ui';
import { SOURCE_CODE_URL } from '@hedgerow/web-shared-util';

@Component({
  selector: 'og-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NoticeHost],
  template: `
    <div class="app">
      @if (signedIn()) {
        <div class="app-frame">
          <header class="mobile-bar">
            <button
              type="button"
              class="sidebar-toggle"
              (click)="menuOpen.set(!menuOpen())"
              [attr.aria-expanded]="menuOpen()"
            >
              Menu
            </button>
            <span class="mobile-bar-title">{{ gardenId() ? gardenName() : 'Hedgerow' }}</span>
          </header>
          @if (menuOpen()) {
            <button
              type="button"
              class="sidebar-backdrop"
              aria-label="Close menu"
              (click)="menuOpen.set(false)"
            ></button>
          }
          <aside class="sidebar" [class.open]="menuOpen()">
            <a class="nav-brand" routerLink="/today">
              <img src="assets/mark.svg" alt="" width="32" height="32" />
              <h1 class="brand-name">Hedgerow</h1>
            </a>
            <div class="sidebar-body">
              <nav class="side-nav" aria-label="Primary">
                <a routerLink="/today" routerLinkActive="active">Today</a>
                <a
                  routerLink="/gardens"
                  routerLinkActive="active"
                  [routerLinkActiveOptions]="{ exact: true }"
                  >Properties</a
                >
                <a routerLink="/plants" routerLinkActive="active">Catalog</a>
                <a routerLink="/favorites" routerLinkActive="active">Favorites</a>
                @if (isAdmin()) {
                  <a routerLink="/admin/pipeline" routerLinkActive="active">Pipeline</a>
                }
              </nav>
              @if (gardenId(); as id) {
                <nav class="side-nav garden-side-nav" aria-label="Garden">
                  <p class="nav-group-label">{{ gardenName() }}</p>
                  @if (openBedName(); as bed) {
                    <p class="nav-bed">{{ bed }}</p>
                  }
                  <a [routerLink]="['/gardens', id, 'layout']" [class.active]="section() === 'plan'"
                    >Plan</a
                  >
                  <a
                    class="nav-sub"
                    [routerLink]="['/gardens', id, 'plantings']"
                    routerLinkActive="active"
                    >Plantings</a
                  >
                  <a
                    class="nav-sub"
                    [routerLink]="['/gardens', id, 'harvests']"
                    routerLinkActive="active"
                    >Harvests</a
                  >
                  <a
                    class="nav-sub"
                    [routerLink]="['/gardens', id, 'varieties']"
                    routerLinkActive="active"
                    >Varieties</a
                  >
                  <a
                    [routerLink]="['/gardens', id, 'calendar']"
                    [class.active]="section() === 'calendar'"
                    >Calendar</a
                  >
                  <a
                    class="nav-sub"
                    [routerLink]="['/gardens', id, 'transplants']"
                    routerLinkActive="active"
                    >Transplants</a
                  >
                  <a
                    class="nav-sub"
                    [routerLink]="['/gardens', id, 'seeds']"
                    routerLinkActive="active"
                    >Seeds</a
                  >
                  <a [routerLink]="['/gardens', id, 'reminders']" routerLinkActive="active"
                    >Tasks</a
                  >
                  <a [routerLink]="['/gardens', id, 'journal']" routerLinkActive="active"
                    >Journal</a
                  >
                  <a [routerLink]="['/gardens', id, 'configure']" routerLinkActive="active"
                    >Settings</a
                  >
                </nav>
              }
            </div>
            <label class="sidebar-units">
              Units
              <select #unitsSelect (change)="changeUnits(unitsSelect)">
                <option value="imperial" [selected]="units() === 'imperial'">
                  Imperial (ft, °F)
                </option>
                <option value="metric" [selected]="units() === 'metric'">Metric (m, °C)</option>
              </select>
            </label>
            <a class="nav-text sidebar-account" routerLink="/account" routerLinkActive="active"
              >Account</a
            >
            <button type="button" class="nav-text sidebar-signout" (click)="logout()">
              Sign out
            </button>
            <a class="source-link" [href]="sourceCodeUrl" target="_blank" rel="noopener"
              >Source code</a
            >
          </aside>
          <main class="shell">
            @if (gardenId(); as id) {
              @if (section() === 'plan') {
                <nav class="section-tabs" aria-label="Plan">
                  <a [routerLink]="['/gardens', id, 'layout']" routerLinkActive="active">Layout</a>
                  <a [routerLink]="['/gardens', id, 'plantings']" routerLinkActive="active"
                    >Plantings</a
                  >
                  <a [routerLink]="['/gardens', id, 'harvests']" routerLinkActive="active"
                    >Harvests</a
                  >
                  <a [routerLink]="['/gardens', id, 'varieties']" routerLinkActive="active"
                    >Varieties</a
                  >
                </nav>
              } @else if (section() === 'calendar') {
                <nav class="section-tabs" aria-label="Calendar">
                  <a [routerLink]="['/gardens', id, 'calendar']" routerLinkActive="active"
                    >Calendar</a
                  >
                  <a [routerLink]="['/gardens', id, 'transplants']" routerLinkActive="active"
                    >Transplants</a
                  >
                  <a [routerLink]="['/gardens', id, 'seeds']" routerLinkActive="active">Seeds</a>
                </nav>
              }
            }
            <router-outlet />
          </main>
          @if (gardenId(); as id) {
            <nav class="garden-tab-bar" aria-label="Garden">
              <a [routerLink]="['/gardens', id, 'layout']" [class.active]="section() === 'plan'"
                >Plan</a
              >
              <a
                [routerLink]="['/gardens', id, 'calendar']"
                [class.active]="section() === 'calendar'"
                >Calendar</a
              >
              <a [routerLink]="['/gardens', id, 'reminders']" routerLinkActive="active">Tasks</a>
              <a [routerLink]="['/gardens', id, 'journal']" routerLinkActive="active">Journal</a>
              <a [routerLink]="['/gardens', id, 'configure']" routerLinkActive="active">Settings</a>
            </nav>
          }
        </div>
      } @else {
        <header class="app-bar">
          <a class="nav-brand" routerLink="/login">
            <img src="assets/mark.svg" alt="" width="32" height="32" />
            <h1 class="brand-name">Hedgerow</h1>
          </a>
          <span class="app-bar-end">
            <a routerLink="/login" routerLinkActive="active">Login</a>
          </span>
        </header>
        <main class="shell">
          <router-outlet />
        </main>
      }
    </div>
    <og-notice-host />
  `,
})
export class AppComponent {
  readonly sourceCodeUrl = SOURCE_CODE_URL;
  private readonly auth = inject(AuthApiService);
  private readonly router = inject(Router);
  private readonly gardens = inject(GardensApiService);
  /** Null until a planner page has started the planner; its code loads with those pages. */
  private readonly planner = inject(OpenPlanner).service;

  readonly menuOpen = signal(false);
  /** Which of the four property sections the page belongs to. */
  readonly section = signal<'plan' | 'calendar' | 'tasks' | 'settings' | null>(null);
  readonly gardenId = signal<string | null>(null);
  readonly gardenName = signal('Garden');
  readonly bedId = signal<string | null>(null);
  readonly openBedName = computed(() => {
    const id = this.bedId();
    if (!id) return null;
    return (
      this.planner()
        ?.draft()
        ?.beds.find((bed) => bed.id === id)?.name ?? null
    );
  });

  @HostListener('window:beforeunload', ['$event'])
  keepUnsavedLayout(event: BeforeUnloadEvent) {
    // Closing the tab cannot wait for a save, so warn while one is outstanding.
    if (!this.planner()?.unsaved()) return;
    event.preventDefault();
    // Older Safari and Firefox still show the prompt only when this is set.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    event.returnValue = '';
  }

  constructor() {
    const notices = inject(NoticeService);
    this.syncGarden(this.router.url);
    this.router.events
      .pipe(filter((e): e is NavigationStart => e instanceof NavigationStart))
      .subscribe(() => notices.clear());
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        this.menuOpen.set(false);
        this.syncGarden(e.urlAfterRedirects);
        this.dropDraftIfLeft(e.urlAfterRedirects);
      });
    const updates = inject(SwUpdate);
    if (updates.isEnabled) {
      updates.versionUpdates
        .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
        .subscribe(() => {
          void updates.activateUpdate().then(() => document.location.reload());
        });
    }
  }

  isAdmin() {
    return this.auth.isAdmin();
  }

  signedIn() {
    return this.auth.isAuthenticated();
  }

  readonly units = computed(() => this.auth.units());

  async changeUnits(select: HTMLSelectElement) {
    const units = select.value === 'metric' ? 'metric' : 'imperial';
    try {
      await this.auth.setUnits(units);
    } catch {
      // Offline or signed out: keep showing the units still in use.
      select.value = this.auth.units();
    }
  }

  async logout() {
    const planner = this.planner();
    if (planner?.dirty() && !window.confirm('Leave without saving this layout?')) return;
    if (planner?.dirty()) planner.discard();
    await this.auth.logout();
    // A full load drops anything of this member's still held in memory.
    window.location.assign('/login');
  }

  private dropDraftIfLeft(url: string) {
    // Closing the tab cannot wait for a save, so warn while one is outstanding.
    const planner = this.planner();
    if (!planner?.unsaved()) return;
    const id = gardenIdFrom(url);
    if (id && staysOnPlanner(id, url)) return;
    planner.discard();
  }

  private syncGarden(url: string) {
    this.bedId.set(bedIdFrom(url));
    this.section.set(sectionFrom(url));
    const id = gardenIdFrom(url);
    if (id === this.gardenId()) return;
    this.gardenId.set(id);
    this.gardenName.set('Garden');
    if (id) void this.loadGardenName(id);
  }

  private async loadGardenName(id: string) {
    const detail = await this.gardens.detail(id);
    if (this.gardenId() === id && detail) this.gardenName.set(detail.name);
  }
}

function gardenIdFrom(url: string): string | null {
  const path = url.split(/[?#]/)[0] ?? '';
  const match = path.match(/^\/gardens\/([^/]+)/);
  return match?.[1] ?? null;
}

function bedIdFrom(url: string): string | null {
  const path = url.split(/[?#]/)[0] ?? '';
  const match = path.match(/^\/gardens\/[^/]+\/layout\/beds\/([^/]+)/);
  return match?.[1] ?? null;
}

function sectionFrom(url: string): 'plan' | 'calendar' | 'tasks' | 'settings' | null {
  const page = (url.split(/[?#]/)[0] ?? '').match(/^\/gardens\/[^/]+\/([^/]+)/)?.[1];
  if (page === 'layout' || page === 'plantings' || page === 'harvests' || page === 'varieties')
    return 'plan';
  if (page === 'calendar' || page === 'transplants' || page === 'seeds') return 'calendar';
  if (page === 'reminders') return 'tasks';
  if (page === 'configure') return 'settings';
  return null;
}

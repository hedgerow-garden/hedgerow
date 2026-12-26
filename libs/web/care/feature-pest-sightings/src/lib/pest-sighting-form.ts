import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type {
  PestLookupItemDto,
  PestSeverity,
  PestSightingDto,
  PlantPestDto,
} from '@hedgerow/shared-types';
import { PestGuidance } from '@hedgerow/web-catalog-ui';
import { localIso } from '@hedgerow/web-shared-util';
import { AuthApiService, errorMessage } from '@hedgerow/web-shared-data-access';
import { PestSightingsApiService } from '@hedgerow/web-care-data-access';

/** How bad a sighting was, in the words the form offers (ADR 0051). */
export const SEVERITY_LABELS: Record<PestSeverity, string> = {
  few: 'A few',
  spreading: 'Spreading',
  damaging: 'Doing damage',
};

/** A planting in the bed, as the form offers it. */
export interface BedPlantingOption {
  id: string;
  name: string;
  /** The dataset crop; null outside the dataset, so it cannot be named as a pest's crop. */
  cropId: string | null;
}

const key = (p: { source: string; id: string }) => `${p.source}:${p.id}`;

/**
 * Records a pest seen on a bed (ADR 0051). The pest is chosen from a lookup,
 * never typed: the catalog's pests, the bed's crops' first, and the
 * property's own. One the lookup lacks is added to the property first. After
 * a catalog pest is recorded, what to do about it is shown. Online only.
 */
@Component({
  selector: 'og-pest-sighting-form',
  standalone: true,
  imports: [FormsModule, PestGuidance],
  template: `
    @if (saved(); as s) {
      <div class="pest-recorded" role="status">
        <p>Recorded {{ s.pest.name }} on {{ s.bedName }}.</p>
      </div>
      @if (guidance(); as g) {
        <h4>What to do</h4>
        <label>
          <input
            type="checkbox"
            [checked]="showConventional()"
            (change)="auth.setShowConventional(!showConventional())"
          />
          Show conventional options
        </label>
        <og-pest-guidance [pest]="g" [showConventional]="showConventional()" />
        <p class="muted small">
          The label is the law: follow it, and choose products labelled for organic use.
        </p>
      }
      <div class="filters">
        <button type="button" class="btn btn-primary" (click)="closed.emit()">Done</button>
      </div>
    } @else if (adding()) {
      <form class="pest-add-form" (ngSubmit)="addPest()" aria-label="Add a pest to this property">
        <p class="muted">
          For a pest the list lacks. Only this property sees it, and no advice comes with it.
        </p>
        <label>
          Pest name
          <input name="ownPestName" required maxlength="80" [(ngModel)]="ownName" />
        </label>
        @if (crops().length) {
          <fieldset>
            <legend>Crops it attacks</legend>
            @for (crop of crops(); track crop.id) {
              <label>
                <input
                  type="checkbox"
                  [name]="'crop-' + crop.id"
                  [checked]="ownCrops.has(crop.id)"
                  (change)="toggleCrop(crop.id)"
                />
                {{ crop.name }}
              </label>
            }
          </fieldset>
        } @else {
          <p class="muted">
            A pest names the crops it attacks: add a plant from the catalog to this bed first.
          </p>
        }
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <div class="filters">
          <button
            type="submit"
            class="btn btn-primary"
            [disabled]="busy() || !crops().length"
            [attr.aria-busy]="busy() || null"
          >
            Add pest
          </button>
          <button type="button" class="btn btn-secondary" (click)="stopAdding()">Back</button>
        </div>
      </form>
    } @else {
      <form class="pest-sighting-form" (ngSubmit)="submit()" aria-label="Record a pest">
        <label>
          Find a pest
          <input
            type="search"
            name="pestSearch"
            autocomplete="off"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
          />
        </label>
        <label>
          Pest
          <select name="pest" required [ngModel]="pestKey()" (ngModelChange)="pestKey.set($event)">
            <option value="">{{ loading() ? 'Loading…' : 'Choose a pest' }}</option>
            @for (group of groups(); track group.label) {
              <optgroup [label]="group.label">
                @for (item of group.items; track item.source + item.id) {
                  <option [value]="item.source + ':' + item.id">
                    {{ item.name }}{{ item.source === 'property' ? " (this property's)" : '' }}
                  </option>
                }
              </optgroup>
            }
          </select>
        </label>
        @if (!loading() && !groups().length) {
          <p class="muted">No pest matches “{{ search() }}”.</p>
        }
        <p>
          <button type="button" class="btn btn-secondary" (click)="startAdding()">
            Not listed? Add it to this property
          </button>
        </p>
        <fieldset>
          <legend>How bad</legend>
          @for (s of severities; track s.value) {
            <label>
              <input type="radio" name="severity" [value]="s.value" [(ngModel)]="severity" />
              {{ s.label }}
            </label>
          }
        </fieldset>
        <label>
          Day seen
          <input type="date" name="seenOn" required [max]="today" [(ngModel)]="seenOn" />
        </label>
        @if (plantings().length) {
          <label>
            On
            <select name="planting" [(ngModel)]="plantingId">
              <option [ngValue]="null">The bed</option>
              @for (p of plantings(); track p.id) {
                <option [ngValue]="p.id">{{ p.name }}</option>
              }
            </select>
          </label>
        }
        <label>
          Note
          <textarea name="note" rows="2" maxlength="2000" [(ngModel)]="note"></textarea>
        </label>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <div class="filters">
          <button
            type="submit"
            class="btn btn-primary"
            [disabled]="busy()"
            [attr.aria-busy]="busy() || null"
          >
            Save sighting
          </button>
          <button type="button" class="btn btn-secondary" (click)="closed.emit()">Cancel</button>
        </div>
      </form>
    }
  `,
})
export class PestSightingForm implements OnInit {
  private readonly api = inject(PestSightingsApiService);
  readonly auth = inject(AuthApiService);

  gardenId = input.required<string>();
  bedId = input.required<string>();
  plantings = input<BedPlantingOption[]>([]);
  /** A catalog pest to start with, such as one a Scout task named. */
  pestId = input<string | null>(null);
  /** Emitted once a sighting is saved, before what to do is shown. */
  recorded = output<PestSightingDto>();
  closed = output();

  readonly today = localIso();
  readonly severities = (Object.keys(SEVERITY_LABELS) as PestSeverity[]).map((value) => ({
    value,
    label: SEVERITY_LABELS[value],
  }));

  items = signal<PestLookupItemDto[]>([]);
  loading = signal(true);
  search = signal('');
  pestKey = signal('');
  busy = signal(false);
  error = signal('');
  adding = signal(false);
  saved = signal<PestSightingDto | null>(null);
  guidance = signal<PlantPestDto | null>(null);
  /** Remembered for the member (ADR 0044, #344). */
  readonly showConventional = this.auth.showConventional;
  severity: PestSeverity = 'few';
  seenOn = localIso();
  plantingId: string | null = null;
  note = '';
  ownName = '';
  ownCrops = new Set<string>();

  /** The lookup, narrowed by the search; the bed's crops' pests in their own group. */
  groups = computed(() => {
    const q = this.search().trim().toLowerCase();
    const matches = this.items().filter(
      (item) =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.aliases.some((a) => a.toLowerCase().includes(q)) ||
        key(item) === this.pestKey(),
    );
    return [
      { label: "On this bed's crops", items: matches.filter((i) => i.attacksBed) },
      { label: 'Other pests', items: matches.filter((i) => !i.attacksBed) },
    ].filter((g) => g.items.length > 0);
  });

  /** The bed's crops, once each, for a property pest to name. */
  crops = computed(() => {
    const seen = new Map<string, string>();
    for (const p of this.plantings())
      if (p.cropId && !seen.has(p.cropId)) seen.set(p.cropId, p.name);
    return [...seen].map(([id, name]) => ({ id, name }));
  });

  ngOnInit() {
    void this.loadLookup();
  }

  private async loadLookup() {
    try {
      this.items.set(await this.api.lookup(this.gardenId(), this.bedId()));
      const start = this.pestId();
      if (start && this.items().some((i) => i.source === 'catalog' && i.id === start)) {
        this.pestKey.set(`catalog:${start}`);
      }
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not load the pests; try when online'));
    } finally {
      this.loading.set(false);
    }
  }

  async submit() {
    const item = this.items().find((i) => key(i) === this.pestKey());
    const problem = !item
      ? 'Choose a pest from the list'
      : !this.seenOn
        ? 'Enter the day you saw it'
        : this.seenOn > this.today
          ? 'The day seen cannot be in the future'
          : '';
    this.error.set(problem);
    if (!item || problem) return;
    this.busy.set(true);
    try {
      const saved = await this.api.record(this.gardenId(), {
        bedId: this.bedId(),
        plantingId: this.plantingId,
        pest: { source: item.source, id: item.id },
        seenOn: this.seenOn,
        severity: this.severity,
        note: this.note.trim() || null,
      });
      this.recorded.emit(saved);
      this.saved.set(saved);
      if (item.source === 'catalog') await this.showGuidance(item.id);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not save the sighting; try when online'));
    } finally {
      this.busy.set(false);
    }
  }

  startAdding() {
    this.ownName = this.search().trim();
    this.ownCrops = new Set(this.crops().map((c) => c.id));
    this.error.set('');
    this.adding.set(true);
  }

  stopAdding() {
    this.error.set('');
    this.adding.set(false);
  }

  toggleCrop(cropId: string) {
    if (!this.ownCrops.delete(cropId)) this.ownCrops.add(cropId);
  }

  async addPest() {
    const name = this.ownName.trim();
    const problem = !name
      ? 'Enter the pest’s name'
      : !this.ownCrops.size
        ? 'Choose at least one crop it attacks'
        : '';
    this.error.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const pest = await this.api.addPest(this.gardenId(), { name, crops: [...this.ownCrops] });
      const item: PestLookupItemDto = {
        id: pest.id,
        source: 'property',
        name: pest.name,
        aliases: [],
        crops: pest.crops,
        attacksBed: true,
      };
      this.items.update((items) => [item, ...items]);
      this.pestKey.set(key(item));
      this.search.set('');
      this.adding.set(false);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not add the pest; try when online'));
    } finally {
      this.busy.set(false);
    }
  }

  /** What to do is a help, not part of the record: failing to load it is not an error. */
  private async showGuidance(pestId: string) {
    try {
      this.guidance.set(await this.api.guidance(this.gardenId(), pestId));
    } catch {
      // The sighting is saved; the member can still read the pest on a plant page.
      this.guidance.set(null);
    }
  }
}

import { Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  plantName,
  VARIETY_NAME_MAX,
  VARIETY_NOTE_MAX,
  type GardenVarietiesDto,
  type GardenVarietyDto,
  type PlantSummaryDto,
} from '@hedgerow/shared-types';
import { PlantPicker } from '@hedgerow/web-catalog-feature-plant-picker';
import { GardensApiService, OnlineRequiredError } from '@hedgerow/web-gardens-data-access';
import { VarietiesApiService } from '@hedgerow/web-plantings-data-access';
import { errorMessage } from '@hedgerow/web-shared-data-access';
import { NoticeService, PlaceMarker } from '@hedgerow/web-shared-ui';
import { isNetworkError } from './network-error';

/** A variety's fields as typed: a blank number is `null` or `''`. */
interface VarietyDraft {
  name: string;
  daysToMaturity: number | null | '';
  note: string;
}

const blank = (): VarietyDraft => ({ name: '', daysToMaturity: null, note: '' });

/** A variety in one line: "Tomato: Gran's Cork · 70 days to harvest". */
function varietyLine(v: GardenVarietyDto): string {
  const days = v.daysToMaturity === null ? '' : ` · ${v.daysToMaturity} days to harvest`;
  return `${plantName(v)}: ${v.name}${days}`;
}

/**
 * A property's own varieties (#308), such as a family heirloom the catalog
 * lacks: each grows by its catalog plant's facts, with its own name and days
 * to maturity. Plantings and seed packets pick one. Online only.
 */
@Component({
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, PlaceMarker, PlantPicker],
  template: `
    <og-place-marker [gardenId]="gardenId" [gardenName]="gardenName()" current="Varieties" />
    <h2>Varieties</h2>
    <p class="muted">
      Your own varieties, such as one saved in the family. Each grows as the catalog plant it is a
      variety of, with its own name and, if you give them, its own days to harvest.
    </p>
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (loadError()) {
      <p class="muted" role="status">{{ loadError() }}</p>
      @if (online()) {
        <button type="button" class="btn btn-secondary" (click)="load()">Try again</button>
      }
    } @else if (list(); as own) {
      <section aria-labelledby="own-varieties">
        <h3 id="own-varieties">Your varieties</h3>
        @if (!own.varieties.length) {
          <p class="muted">No varieties of your own yet.</p>
        } @else {
          <ul class="card-list">
            @for (v of own.varieties; track v.id) {
              <li class="stack">
                @if (editingId() === v.id) {
                  <form class="filters" (ngSubmit)="save(v)">
                    <span>{{ plantName(v) }}</span>
                    <ng-container
                      *ngTemplateOutlet="fields; context: { $implicit: edit, key: 'edit' }"
                    />
                    <button type="submit" class="btn btn-primary" [disabled]="busy('save')">
                      Save
                    </button>
                    <button type="button" class="btn btn-secondary" (click)="editingId.set(null)">
                      Cancel
                    </button>
                  </form>
                } @else {
                  <span>{{ line(v) }}</span>
                  @if (v.note) {
                    <span class="muted">{{ v.note }}</span>
                  }
                  @if (canEdit()) {
                    <span class="member-actions">
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [attr.aria-label]="'Edit ' + v.name"
                        (click)="startEdit(v)"
                      >
                        Edit
                      </button>
                      @if (confirmDeleteId() !== v.id) {
                        <button
                          type="button"
                          class="btn btn-secondary"
                          [attr.aria-label]="'Delete ' + v.name"
                          (click)="confirmDeleteId.set(v.id)"
                        >
                          Delete
                        </button>
                      } @else {
                        <button
                          type="button"
                          class="btn btn-destructive"
                          [attr.aria-label]="'Confirm delete ' + v.name"
                          [disabled]="busy('delete')"
                          (click)="remove(v)"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary"
                          (click)="confirmDeleteId.set(null)"
                        >
                          Cancel
                        </button>
                      }
                    </span>
                  }
                }
              </li>
            }
          </ul>
        }
      </section>
      @if (canEdit()) {
        <section aria-labelledby="add-variety">
          <h3 id="add-variety">Add a variety</h3>
          <p class="muted">Find the plant it is a variety of.</p>
          <og-plant-picker
            inputName="varietySearch"
            searchLabel="Search catalog"
            placeholder="Search catalog"
            submitLabel="Search catalog"
            [requireQuery]="true"
            [beforeSearch]="allowCatalogSearch"
            (results)="onCatalog($event)"
            (failed)="fail($event)"
          />
          <ul class="card-list">
            @for (plant of catalogHits(); track plant.id) {
              <li class="stack">
                <span>{{ plantName(plant) }}</span>
                <form class="filters" (ngSubmit)="add(plant)">
                  <ng-container
                    *ngTemplateOutlet="
                      fields;
                      context: { $implicit: draftFor(plant.id), key: plant.id }
                    "
                  />
                  <button
                    type="submit"
                    class="btn btn-primary"
                    [attr.aria-label]="'Add a variety of ' + plantName(plant)"
                    [disabled]="busy('add')"
                  >
                    Add
                  </button>
                </form>
              </li>
            }
          </ul>
        </section>
      }
    } @else {
      <p class="muted">Garden unavailable or not found.</p>
    }

    <ng-template #fields let-draft let-key="key">
      <label>
        Name
        <input
          type="text"
          required
          [maxlength]="nameMax"
          [name]="key + '-name'"
          [attr.name]="key + '-name'"
          [(ngModel)]="draft.name"
        />
      </label>
      <label>
        Days to harvest
        <input
          type="number"
          min="1"
          max="730"
          step="1"
          [name]="key + '-days'"
          [attr.name]="key + '-days'"
          [(ngModel)]="draft.daysToMaturity"
          placeholder="As the plant"
        />
      </label>
      <label>
        Note
        <input
          type="text"
          [maxlength]="noteMax"
          [name]="key + '-note'"
          [attr.name]="key + '-note'"
          [(ngModel)]="draft.note"
        />
      </label>
    </ng-template>
  `,
})
export class GardenVarietiesPage implements OnInit {
  readonly plantName = plantName;
  readonly line = varietyLine;
  readonly nameMax = VARIETY_NAME_MAX;
  readonly noteMax = VARIETY_NOTE_MAX;
  private readonly api = inject(VarietiesApiService);
  private readonly gardensApi = inject(GardensApiService);
  private readonly route = inject(ActivatedRoute);
  readonly notices = inject(NoticeService);

  gardenId = '';
  gardenName = signal('Garden');
  list = signal<GardenVarietiesDto | null>(null);
  loading = signal(true);
  /** Why the varieties could not load; distinct from a property that does not exist. */
  loadError = signal('');
  catalogHits = signal<PlantSummaryDto[]>([]);
  editingId = signal<string | null>(null);
  confirmDeleteId = signal<string | null>(null);
  online = signal(typeof navigator === 'undefined' || navigator.onLine);
  edit: VarietyDraft = blank();
  private readonly drafts = new Map<string, VarietyDraft>();

  ngOnInit() {
    this.gardenId = this.route.snapshot.paramMap.get('id') ?? '';
    if (this.gardenId) void this.load();
  }

  @HostListener('window:online')
  onWindowOnline() {
    this.online.set(true);
    if (this.loadError()) void this.load();
  }

  @HostListener('window:offline')
  onWindowOffline() {
    this.online.set(false);
  }

  canEdit() {
    const role = this.list()?.myRole;
    return role === 'owner' || role === 'collaborator';
  }

  busy(action: string) {
    return this.notices.busyMap().has(`variety-${action}`);
  }

  draftFor(plantId: string): VarietyDraft {
    let draft = this.drafts.get(plantId);
    if (!draft) {
      draft = blank();
      this.drafts.set(plantId, draft);
    }
    return draft;
  }

  async load() {
    this.loading.set(true);
    this.loadError.set('');
    try {
      const [list, detail] = await Promise.all([
        this.api.list(this.gardenId),
        this.gardensApi.detail(this.gardenId),
      ]);
      this.list.set(list);
      if (detail) this.gardenName.set(detail.name);
    } catch (err) {
      this.list.set(null);
      this.loadError.set(
        isNetworkError(err)
          ? 'Could not load varieties while offline. They load again when you are back online.'
          : `Could not load varieties: ${errorMessage(err, 'Something went wrong')}`,
      );
    } finally {
      this.loading.set(false);
    }
  }

  allowCatalogSearch = () => {
    if (this.online()) return true;
    this.fail(new OnlineRequiredError());
    return false;
  };

  onCatalog(items: PlantSummaryDto[]) {
    this.catalogHits.set(items);
    if (!items.length) this.notices.error('No plants match that search.');
  }

  async add(plant: PlantSummaryDto) {
    await this.write('add', async () => {
      await this.api.add(this.gardenId, {
        plantId: plant.id,
        ...fieldsOf(this.draftFor(plant.id)),
      });
      this.drafts.delete(plant.id);
      this.catalogHits.set([]);
      this.notices.success('Variety added');
    });
  }

  startEdit(v: GardenVarietyDto) {
    this.edit = { name: v.name, daysToMaturity: v.daysToMaturity, note: v.note ?? '' };
    this.confirmDeleteId.set(null);
    this.editingId.set(v.id);
  }

  async save(v: GardenVarietyDto) {
    await this.write('save', async () => {
      await this.api.change(this.gardenId, v.id, fieldsOf(this.edit));
      this.editingId.set(null);
      this.notices.success('Variety saved');
    });
  }

  async remove(v: GardenVarietyDto) {
    await this.write('delete', async () => {
      await this.api.remove(this.gardenId, v.id);
      this.confirmDeleteId.set(null);
    });
  }

  fail(err: unknown) {
    this.catalogHits.set([]);
    this.notices.error(errorMessage(err, 'Something went wrong'));
  }

  /** Runs a change while online, then reloads the list; an error is shown, not thrown. */
  private async write(action: string, work: () => Promise<void>) {
    await this.notices.run(`variety-${action}`, async () => {
      if (!this.online()) {
        this.fail(new OnlineRequiredError());
        return;
      }
      try {
        await work();
        await this.load();
      } catch (err) {
        this.notices.error(errorMessage(err, 'Something went wrong'));
      }
    });
  }
}

/** A draft as the API takes it: a blank number or note becomes `null`. */
function fieldsOf(draft: VarietyDraft) {
  const days = draft.daysToMaturity;
  return {
    name: draft.name.trim(),
    daysToMaturity: days === '' || days === null ? null : days,
    note: draft.note.trim() || null,
  };
}

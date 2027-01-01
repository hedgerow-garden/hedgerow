import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  plantName,
  SEED_PACKET_NOTE_MAX,
  type GardenVarietyDto,
  type PlantSummaryDto,
  type SeedPacketDto,
  type SeedPacketsDto,
} from '@hedgerow/shared-types';
import { formatSeedGrams } from '@hedgerow/units';
import { PlantPicker } from '@hedgerow/web-catalog-feature-plant-picker';
import { GardensApiService, OnlineRequiredError } from '@hedgerow/web-gardens-data-access';
import { SeedPacketsApiService, VarietiesApiService } from '@hedgerow/web-plantings-data-access';
import { errorMessage } from '@hedgerow/web-shared-data-access';
import { NoticeService, PlaceMarker } from '@hedgerow/web-shared-ui';
import { isNetworkError } from './network-error';

/** A number field as typed: blank is `null` or `''`. */
type TypedNumber = number | null | '';

/** A packet's variety, year, and amounts as typed; `''` is no variety of its own. */
interface PacketDraft {
  varietyId: string;
  packedForYear: TypedNumber;
  grams: TypedNumber;
  seeds: TypedNumber;
  note: string;
}

const blank = (): PacketDraft => ({
  varietyId: '',
  packedForYear: null,
  grams: null,
  seeds: null,
  note: '',
});
const valueOf = (n: TypedNumber) => (n === '' || n === null ? null : n);

/** How much is in a packet: "2.5 g · 300 seeds"; empty when neither is recorded. */
function packetAmount(packet: Pick<SeedPacketDto, 'grams' | 'seeds'>): string {
  const parts: string[] = [];
  if (packet.grams !== null) parts.push(formatSeedGrams(packet.grams));
  if (packet.seeds !== null) {
    parts.push(`${packet.seeds.toLocaleString('en-US')} ${packet.seeds === 1 ? 'seed' : 'seeds'}`);
  }
  return parts.join(' · ');
}

/** Whether a packet's seed is still good, in a phrase; empty when unknown. */
function viabilityNote(packet: Pick<SeedPacketDto, 'viability'>): string {
  const { status, goodThrough } = packet.viability;
  if (status === 'good') return `Good through ${goodThrough}`;
  if (status === 'old' && goodThrough !== null)
    return `Past its best since ${goodThrough + 1}: sow a few to test it first`;
  return '';
}

/**
 * A property's seed packets (#307): what the household has, whether each is
 * still good, and which can be sown this week. Online only.
 */
@Component({
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, PlaceMarker, PlantPicker],
  template: `
    <og-place-marker [gardenId]="gardenId" [gardenName]="gardenName()" current="Seeds" />
    <h2>Seeds</h2>
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (loadError()) {
      <p class="muted" role="status">{{ loadError() }}</p>
      @if (online()) {
        <button type="button" class="btn btn-secondary" (click)="load()">Try again</button>
      }
    } @else if (list(); as seeds) {
      @if (sowable().length) {
        <section aria-labelledby="sow-this-week">
          <h3 id="sow-this-week">Sow this week</h3>
          <ul class="card-list">
            @for (p of sowable(); track p.id) {
              <li>{{ line(p) }}</li>
            }
          </ul>
        </section>
      }
      <section aria-labelledby="seed-packets">
        <h3 id="seed-packets">Packets</h3>
        @if (!seeds.packets.length) {
          <p class="muted">
            No seed packets yet. Add the ones you have, and this page says which to sow each week.
          </p>
        } @else {
          <ul class="card-list">
            @for (p of seeds.packets; track p.id) {
              <li class="stack">
                @if (editingId() === p.id) {
                  <form class="filters" (ngSubmit)="save(p)">
                    <span>{{ plantName(p) }}</span>
                    <ng-container
                      *ngTemplateOutlet="
                        fields;
                        context: { $implicit: edit, key: 'edit', plantId: p.plantId }
                      "
                    />
                    <button type="submit" class="btn btn-primary" [disabled]="busy('save')">
                      Save
                    </button>
                    <button type="button" class="btn btn-secondary" (click)="editingId.set(null)">
                      Cancel
                    </button>
                  </form>
                } @else {
                  <span>{{ line(p) }}</span>
                  @if (p.note) {
                    <span class="muted">{{ p.note }}</span>
                  }
                  @if (canEdit()) {
                    <span class="member-actions">
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [attr.aria-label]="'Edit ' + plantName(p) + ' packet'"
                        (click)="startEdit(p)"
                      >
                        Edit
                      </button>
                      @if (confirmDeleteId() !== p.id) {
                        <button
                          type="button"
                          class="btn btn-secondary"
                          [attr.aria-label]="'Delete ' + plantName(p) + ' packet'"
                          (click)="confirmDeleteId.set(p.id)"
                        >
                          Delete
                        </button>
                      } @else {
                        <button
                          type="button"
                          class="btn btn-destructive"
                          [attr.aria-label]="'Confirm delete ' + plantName(p) + ' packet'"
                          [disabled]="busy('delete')"
                          (click)="remove(p)"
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
        <section aria-labelledby="add-packet">
          <h3 id="add-packet">Add a packet</h3>
          <og-plant-picker
            inputName="seedSearch"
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
                      context: { $implicit: draftFor(plant.id), key: plant.id, plantId: plant.id }
                    "
                  />
                  <button
                    type="submit"
                    class="btn btn-primary"
                    [attr.aria-label]="'Add ' + plantName(plant) + ' packet'"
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

    <ng-template #fields let-draft let-key="key" let-plantId="plantId">
      @let own = varietiesOf(plantId);
      @if (own.length) {
        <label>
          Variety
          <select
            [name]="key + '-variety'"
            [attr.name]="key + '-variety'"
            [(ngModel)]="draft.varietyId"
          >
            <option value="">As the catalog has it</option>
            @for (v of own; track v.id) {
              <option [value]="v.id">{{ v.name }}</option>
            }
          </select>
        </label>
      }
      <label>
        Packed for
        <input
          type="number"
          min="1900"
          max="2500"
          step="1"
          [name]="key + '-year'"
          [attr.name]="key + '-year'"
          [(ngModel)]="draft.packedForYear"
          placeholder="Year"
        />
      </label>
      <label>
        Grams
        <input
          type="number"
          min="0"
          step="0.1"
          [name]="key + '-grams'"
          [attr.name]="key + '-grams'"
          [(ngModel)]="draft.grams"
        />
      </label>
      <label>
        Seeds
        <input
          type="number"
          min="0"
          step="1"
          [name]="key + '-seeds'"
          [attr.name]="key + '-seeds'"
          [(ngModel)]="draft.seeds"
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
export class GardenSeedsPage implements OnInit {
  readonly plantName = plantName;
  readonly noteMax = SEED_PACKET_NOTE_MAX;
  private readonly api = inject(SeedPacketsApiService);
  private readonly varietiesApi = inject(VarietiesApiService);
  private readonly gardensApi = inject(GardensApiService);
  private readonly route = inject(ActivatedRoute);
  readonly notices = inject(NoticeService);

  gardenId = '';
  gardenName = signal('Garden');
  list = signal<SeedPacketsDto | null>(null);
  loading = signal(true);
  /** Why the packets could not load; distinct from a property that does not exist. */
  loadError = signal('');
  catalogHits = signal<PlantSummaryDto[]>([]);
  /** The property's own varieties (#308), for a packet to be of one. */
  varieties = signal<GardenVarietyDto[]>([]);
  editingId = signal<string | null>(null);
  confirmDeleteId = signal<string | null>(null);
  online = signal(typeof navigator === 'undefined' || navigator.onLine);
  edit: PacketDraft = blank();
  private readonly drafts = new Map<string, PacketDraft>();

  readonly sowable = computed(() => this.list()?.packets.filter((p) => p.sowThisWeek) ?? []);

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
    return this.notices.busyMap().has(`seed-${action}`);
  }

  /** A packet in one line: its plant, year, amount, and whether it is still good. */
  line(p: SeedPacketDto): string {
    return [
      plantName(p),
      p.packedForYear === null ? '' : `packed for ${p.packedForYear}`,
      packetAmount(p),
      viabilityNote(p),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  varietiesOf(plantId: string): GardenVarietyDto[] {
    return this.varieties().filter((v) => v.plantId === plantId);
  }

  draftFor(plantId: string): PacketDraft {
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
      const [list, detail, own] = await Promise.all([
        this.api.list(this.gardenId),
        this.gardensApi.detail(this.gardenId),
        this.varietiesApi.list(this.gardenId),
      ]);
      this.list.set(list);
      this.varieties.set(own.varieties);
      if (detail) this.gardenName.set(detail.name);
    } catch (err) {
      this.list.set(null);
      this.loadError.set(
        isNetworkError(err)
          ? 'Could not load seed packets while offline. They load again when you are back online.'
          : `Could not load seed packets: ${errorMessage(err, 'Something went wrong')}`,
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
      this.notices.success('Seed packet added');
    });
  }

  startEdit(p: SeedPacketDto) {
    this.edit = {
      varietyId: p.varietyId ?? '',
      packedForYear: p.packedForYear,
      grams: p.grams,
      seeds: p.seeds,
      note: p.note ?? '',
    };
    this.confirmDeleteId.set(null);
    this.editingId.set(p.id);
  }

  async save(p: SeedPacketDto) {
    await this.write('save', async () => {
      await this.api.change(this.gardenId, p.id, fieldsOf(this.edit));
      this.editingId.set(null);
      this.notices.success('Seed packet saved');
    });
  }

  async remove(p: SeedPacketDto) {
    await this.write('delete', async () => {
      await this.api.remove(this.gardenId, p.id);
      this.confirmDeleteId.set(null);
    });
  }

  fail(err: unknown) {
    this.catalogHits.set([]);
    this.notices.error(errorMessage(err, 'Something went wrong'));
  }

  /** Runs a change while online, then reloads the list; an error is shown, not thrown. */
  private async write(action: string, work: () => Promise<void>) {
    await this.notices.run(`seed-${action}`, async () => {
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

/** A draft as the API takes it: blanks become `null`. */
function fieldsOf(draft: PacketDraft) {
  return {
    varietyId: draft.varietyId || null,
    packedForYear: valueOf(draft.packedForYear),
    grams: valueOf(draft.grams),
    seeds: valueOf(draft.seeds),
    note: draft.note.trim() || null,
  };
}

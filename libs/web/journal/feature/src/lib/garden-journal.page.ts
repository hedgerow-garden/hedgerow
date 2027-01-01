import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import {
  plantName,
  type GardenRole,
  type JournalDto,
  type JournalEntryDto,
  type NamedBedDto,
  type PestSightingDto,
} from '@hedgerow/shared-types';
import { JournalApiService, shrinkPhoto, type QueuedNote } from '@hedgerow/web-journal-data-access';
import { PlantingsApiService, type ClientPlantingList } from '@hedgerow/web-plantings-data-access';
import { errorMessage } from '@hedgerow/web-shared-data-access';
import { formatDay } from '@hedgerow/web-shared-ui';
import { localIso } from '@hedgerow/web-shared-util';

/** How bad a sighting was, in the sighting form's words (ADR 0051). */
const SEVERITY: Record<PestSightingDto['severity'], string> = {
  few: 'a few',
  spreading: 'spreading',
  damaging: 'doing damage',
};

/** One line of the journal: a note, or a pest sighting, on its day. */
type JournalLine =
  | { kind: 'note'; day: string; entry: JournalEntryDto }
  | { kind: 'sighting'; day: string; sighting: PestSightingDto };

/** The tomorrow a member a time zone ahead may already be in, as the API allows. */
function tomorrow(): string {
  const next = new Date(`${localIso()}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/**
 * A property's journal (ADR 0063): dated notes on the property, a bed, or a
 * planting, with photos, and the pest sightings beside them, newest first.
 * With no connection a note waits on the device, shown above the journal,
 * and is sent when the page loads or the connection returns (#542).
 */
@Component({
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <h2>Journal</h2>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    @if (notice()) {
      <p class="muted" role="status">{{ notice() }}</p>
    }
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else {
      @if (canEdit()) {
        <form class="stack journal-form" (ngSubmit)="save()" aria-label="Write in the journal">
          <label>
            Day
            <input type="date" name="writtenOn" required [max]="latest" [(ngModel)]="writtenOn" />
          </label>
          <label>
            Bed
            <select name="bedId" [(ngModel)]="bedId">
              <option value="">The whole property</option>
              @for (bed of beds(); track bed.id) {
                <option [value]="bed.id">{{ bed.name }}</option>
              }
            </select>
          </label>
          <label>
            Planting
            <select name="plantingId" [(ngModel)]="plantingId">
              <option value="">None</option>
              @for (planting of plantingsIn(bedId); track planting.id) {
                <option [value]="planting.id">{{ planting.name }}</option>
              }
            </select>
          </label>
          <label>
            Note
            <textarea name="note" rows="4" required maxlength="4000" [(ngModel)]="note"></textarea>
          </label>
          <label>
            Photos
            <input
              #photoInput
              type="file"
              name="photos"
              accept="image/*"
              multiple
              [disabled]="offline()"
              (change)="photos = [...(photoInput.files ?? [])]"
            />
          </label>
          @if (offline()) {
            <p class="muted">Photos need a connection.</p>
          }
          <div class="filters">
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              {{ saving() ?? 'Save entry' }}
            </button>
          </div>
        </form>
      }
      @if (queued().length) {
        <h3>Waiting to send</h3>
        <ol class="card-list journal" aria-label="Notes waiting to send">
          @for (waiting of queued(); track waiting.body.id) {
            <li class="stack journal-line">
              <p class="muted">{{ aboutWaiting(waiting) }}</p>
              <p class="journal-note">{{ waiting.body.note }}</p>
              @if (waiting.failedMessage) {
                <p class="error">Not sent: {{ waiting.failedMessage }}</p>
              } @else {
                <p class="muted">Sent when you are online.</p>
              }
              <div class="filters">
                <button
                  type="button"
                  class="btn btn-secondary"
                  [attr.aria-label]="'Discard the note from ' + formatDay(waiting.body.writtenOn)"
                  (click)="discard(waiting)"
                >
                  Discard
                </button>
              </div>
            </li>
          }
        </ol>
      }
      @if (offline()) {
        <p class="muted">
          Connect to read the journal.
          @if (canEdit()) {
            A note you write now waits on this device.
          }
        </p>
      } @else if (journal(); as data) {
        <label class="journal-filter">
          Show
          <select #show (change)="filterBy(show.value)">
            <option value="">Everything</option>
            @for (bed of beds(); track bed.id) {
              <option [value]="bed.id" [selected]="bed.id === shownBed()">{{ bed.name }}</option>
            }
          </select>
        </label>
        @if (lines(data).length === 0) {
          <p class="muted">Nothing written yet.</p>
        } @else {
          <ol class="card-list journal">
            @for (line of lines(data); track lineKey(line)) {
              <li class="stack journal-line">
                @if (line.kind === 'note') {
                  <p class="muted">{{ about(line.day, line.entry) }}</p>
                  @if (editing() === line.entry.id) {
                    <form
                      class="stack"
                      (ngSubmit)="saveEdit(line.entry)"
                      aria-label="Change the note"
                    >
                      <label>
                        Note
                        <textarea
                          name="edited"
                          rows="4"
                          required
                          maxlength="4000"
                          [(ngModel)]="edited"
                        ></textarea>
                      </label>
                      <div class="filters">
                        <button type="submit" class="btn btn-primary">Save</button>
                        <button type="button" class="btn btn-secondary" (click)="editing.set(null)">
                          Cancel
                        </button>
                      </div>
                    </form>
                  } @else {
                    <p class="journal-note">{{ line.entry.note }}</p>
                  }
                  @if (line.entry.photos.length) {
                    <div class="journal-photos">
                      @for (photo of line.entry.photos; track photo.id; let i = $index) {
                        <figure>
                          <a [href]="photoUrl(photo.id)" target="_blank" rel="noopener">
                            <img
                              [src]="photoUrl(photo.id)"
                              [alt]="'Photo ' + (i + 1) + ' from ' + formatDay(line.day)"
                              loading="lazy"
                            />
                          </a>
                          @if (canEdit()) {
                            <button
                              type="button"
                              class="btn btn-secondary"
                              [attr.aria-label]="
                                'Delete photo ' + (i + 1) + ' from ' + formatDay(line.day)
                              "
                              (click)="removePhoto(photo.id)"
                            >
                              Delete photo
                            </button>
                          }
                        </figure>
                      }
                    </div>
                  }
                  @if (canEdit() && editing() !== line.entry.id) {
                    <div class="filters">
                      <button type="button" class="btn btn-secondary" (click)="edit(line.entry)">
                        Edit
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [attr.aria-label]="'Delete the entry from ' + formatDay(line.day)"
                        (click)="remove(line.entry)"
                      >
                        Delete
                      </button>
                    </div>
                  }
                } @else {
                  <p class="muted">
                    {{ formatDay(line.day) }} · {{ line.sighting.bedName }}
                    @if (line.sighting.recordedBy) {
                      · {{ line.sighting.recordedBy }}
                    }
                  </p>
                  <p>
                    <strong>Pest seen: {{ line.sighting.pest.name }}</strong
                    >,
                    {{ severity(line.sighting) }}
                  </p>
                  @if (line.sighting.note) {
                    <p class="journal-note">{{ line.sighting.note }}</p>
                  }
                  <p>
                    <a [routerLink]="['/gardens', gardenId, 'layout', 'beds', line.sighting.bedId]"
                      >Open {{ line.sighting.bedName }}</a
                    >
                  </p>
                }
              </li>
            }
          </ol>
          @if (data.olderBefore; as before) {
            <button
              type="button"
              class="secondary"
              [disabled]="loadingOlder()"
              (click)="showOlder(data, before)"
            >
              {{ loadingOlder() ? 'Loading…' : 'Show older entries' }}
            </button>
          }
        }
      }
    }
  `,
})
export class GardenJournalPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(JournalApiService);
  private readonly plantingsApi = inject(PlantingsApiService);
  readonly formatDay = formatDay;
  readonly latest = tomorrow();

  gardenId = '';
  readonly journal = signal<JournalDto | null>(null);
  readonly beds = signal<NamedBedDto[]>([]);
  readonly plantings = signal<Array<{ id: string; name: string; bedId: string | null }>>([]);
  readonly loading = signal(true);
  readonly offline = signal(false);
  readonly error = signal<string | null>(null);
  /** What became of the last note, such as that it waits on the device. */
  readonly notice = signal<string | null>(null);
  /** This device's notes waiting to be sent, oldest first. */
  readonly queued = signal<QueuedNote[]>([]);
  /** The member's role from the plantings kept on the device, for when the journal cannot load. */
  private readonly keptRole = signal<GardenRole | null>(null);
  /** What the save button says while it works, such as "Adding photo 2 of 3…"; null when idle. */
  readonly saving = signal<string | null>(null);
  readonly shownBed = signal('');
  readonly loadingOlder = signal(false);
  readonly editing = signal<string | null>(null);

  writtenOn = localIso();
  bedId = '';
  plantingId = '';
  note = '';
  photos: File[] = [];
  edited = '';
  /** The beds and plantings the form offers, read once from the server. */
  private placesLoaded = false;

  constructor() {
    const onOnline = () => void this.load();
    window.addEventListener('online', onOnline);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('online', onOnline));
  }

  ngOnInit() {
    this.gardenId = this.route.snapshot.paramMap.get('id') ?? '';
    this.shownBed.set(this.route.snapshot.queryParamMap.get('bedId') ?? '');
    void this.load();
  }

  canEdit(): boolean {
    const role = this.journal()?.myRole ?? this.keptRole();
    return role === 'owner' || role === 'collaborator';
  }

  photoUrl(photoId: string) {
    return this.api.photoUrl(this.gardenId, photoId);
  }

  /** The plantings the form offers: the chosen bed's, or every one for the whole property. */
  plantingsIn(bedId: string) {
    return bedId ? this.plantings().filter((p) => p.bedId === bedId) : this.plantings();
  }

  /** Notes and sightings together, newest day first; on one day, notes before sightings. */
  lines(data: JournalDto): JournalLine[] {
    const lines: JournalLine[] = [
      ...data.entries.map((entry) => ({ kind: 'note' as const, day: entry.writtenOn, entry })),
      ...data.sightings.map((sighting) => ({
        kind: 'sighting' as const,
        day: sighting.seenOn,
        sighting,
      })),
    ];
    // Array.prototype.sort is stable, so each list keeps its own order within a day.
    return lines.sort((a, b) => b.day.localeCompare(a.day));
  }

  lineKey(line: JournalLine) {
    return line.kind === 'note' ? `n:${line.entry.id}` : `s:${line.sighting.id}`;
  }

  /** "Jun 3 · North · Tomato · Ann": the day, then what it is about, then who wrote it. */
  about(day: string, entry: JournalEntryDto) {
    return [formatDay(day), entry.bedName, entry.plantingName, entry.author]
      .filter(Boolean)
      .join(' · ');
  }

  /** "Jun 3 · North · Tomato": a waiting note's day and what it is about. */
  aboutWaiting(waiting: QueuedNote) {
    return [formatDay(waiting.body.writtenOn), waiting.bedName, waiting.plantingName]
      .filter(Boolean)
      .join(' · ');
  }

  async discard(waiting: QueuedNote) {
    await this.act(
      () => this.api.discard(waiting.body.id),
      'Could not discard the note; reload and try again',
    );
  }

  severity(sighting: PestSightingDto) {
    return SEVERITY[sighting.severity];
  }

  async filterBy(bedId: string) {
    this.shownBed.set(bedId);
    await this.load();
  }

  /**
   * Writes the entry, then adds its photos one at a time, each shrunk on the
   * device first. With no connection the note waits on the device, without photos.
   */
  async save() {
    this.error.set(null);
    this.notice.set(null);
    this.saving.set('Saving…');
    try {
      const entry = await this.api.write(
        this.gardenId,
        {
          writtenOn: this.writtenOn,
          note: this.note,
          bedId: this.bedId || null,
          plantingId: this.plantingId || null,
        },
        {
          bedName: this.beds().find((b) => b.id === this.bedId)?.name ?? null,
          plantingName: this.plantings().find((p) => p.id === this.plantingId)?.name ?? null,
        },
      );
      const failed = entry ? await this.addPhotos(entry.id, this.photos) : 0;
      if (!entry) {
        this.notice.set(
          this.photos.length
            ? 'No connection: the note waits on this device, without its photos, which need a connection.'
            : 'No connection: the note waits on this device and is sent when you are online.',
        );
      }
      this.note = '';
      this.photos = [];
      if (failed) {
        this.error.set(
          `The entry is saved, but ${failed === 1 ? 'a photo' : `${failed} photos`} could not be added.`,
        );
      }
      await this.load();
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not save the entry'));
    } finally {
      this.saving.set(null);
    }
  }

  edit(entry: JournalEntryDto) {
    this.edited = entry.note;
    this.editing.set(entry.id);
  }

  async saveEdit(entry: JournalEntryDto) {
    await this.act(async () => {
      await this.api.change(this.gardenId, entry.id, { note: this.edited });
      this.editing.set(null);
    }, 'Could not change the note; try when online');
  }

  async remove(entry: JournalEntryDto) {
    await this.act(
      () => this.api.remove(this.gardenId, entry.id),
      'Could not delete the entry; try when online',
    );
  }

  async removePhoto(photoId: string) {
    await this.act(
      () => this.api.removePhoto(this.gardenId, photoId),
      'Could not delete the photo; try when online',
    );
  }

  /** @returns How many photos could not be added. */
  private async addPhotos(entryId: string, files: File[]): Promise<number> {
    let failed = 0;
    for (const [i, file] of files.entries()) {
      this.saving.set(`Adding photo ${i + 1} of ${files.length}…`);
      try {
        await this.api.addPhoto(this.gardenId, entryId, await shrinkPhoto(file));
      } catch {
        // Counted and said once, after the rest are tried.
        failed += 1;
      }
    }
    return failed;
  }

  private async act(run: () => Promise<unknown>, failure: string) {
    this.error.set(null);
    try {
      await run();
      await this.load();
    } catch (err) {
      this.error.set(errorMessage(err, failure));
    }
  }

  /** Adds the next page of older entries and sightings below the ones shown. */
  async showOlder(shown: JournalDto, before: string) {
    this.loadingOlder.set(true);
    try {
      const bedId = this.shownBed();
      const older = await this.api.list(this.gardenId, {
        ...(bedId ? { bedId } : {}),
        before,
      });
      this.journal.set({
        ...shown,
        entries: [...shown.entries, ...older.entries],
        sightings: [...shown.sightings, ...older.sightings],
        olderBefore: older.olderBefore,
      });
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not load older entries'));
    } finally {
      this.loadingOlder.set(false);
    }
  }

  /**
   * Sends the notes waiting on the device, then reads the journal and the
   * form's beds and plantings. With no connection the plantings kept on the
   * device still fill the form, so a note can be written.
   */
  private async load() {
    this.loading.set(this.journal() === null && !this.offline());
    // A note that cannot be sent now stays queued, and shows so below.
    await this.api.send(this.gardenId).catch(() => 0);
    const bedId = this.shownBed();
    const [journal, places] = await Promise.allSettled([
      this.api.list(this.gardenId, bedId ? { bedId } : {}),
      this.placesLoaded ? Promise.resolve(null) : this.plantingsApi.list(this.gardenId),
    ]);
    if (places.status === 'fulfilled' && places.value) this.showPlaces(places.value);
    if (journal.status === 'fulfilled') {
      this.journal.set(journal.value);
      this.offline.set(false);
      this.placesLoaded ||= places.status === 'fulfilled';
    } else if (journal.reason instanceof HttpErrorResponse && journal.reason.status === 0) {
      this.offline.set(true);
    } else {
      this.error.set(errorMessage(journal.reason, 'Could not load the journal'));
    }
    this.queued.set(await this.api.pending(this.gardenId).catch(() => []));
    this.loading.set(false);
  }

  private showPlaces(list: ClientPlantingList) {
    this.keptRole.set(list.myRole);
    this.beds.set(list.beds);
    this.plantings.set(
      list.plantings.map((p) => ({ id: p.id, name: plantName(p), bedId: p.bedId })),
    );
  }
}

import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PestSeverity, PestSightingDto } from '@hedgerow/shared-types';
import { formatDay } from '@hedgerow/web-shared-ui';
import { localIso } from '@hedgerow/web-shared-util';
import { errorMessage } from '@hedgerow/web-shared-data-access';
import { PestSightingForm, SEVERITY_LABELS, type BedPlantingOption } from './pest-sighting-form';
import { PestSightingsApiService } from '@hedgerow/web-care-data-access';

/**
 * The pests seen on a bed, newest first, and the form to record one (ADR
 * 0051). Members read; owners and collaborators record, change, and delete.
 * Online only: nothing is queued.
 */
@Component({
  selector: 'og-pest-sightings-panel',
  standalone: true,
  imports: [FormsModule, PestSightingForm],
  template: `
    <section class="pest-sightings" aria-labelledby="pests-seen-heading">
      <h4 id="pests-seen-heading">Pests seen</h4>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      @if (loading()) {
        <p class="muted">Loading…</p>
      } @else if (!sightings().length) {
        <p class="muted">None recorded on this bed.</p>
      } @else {
        <ul class="card-list">
          @for (s of sightings(); track s.id) {
            <li>
              @if (editing() === s.id) {
                <form (ngSubmit)="saveChange(s)" [attr.aria-label]="'Change ' + s.pest.name">
                  <strong>{{ s.pest.name }}</strong>
                  <fieldset>
                    <legend>How bad</legend>
                    @for (option of severities; track option.value) {
                      <label>
                        <input
                          type="radio"
                          name="editSeverity"
                          [value]="option.value"
                          [(ngModel)]="draft.severity"
                        />
                        {{ option.label }}
                      </label>
                    }
                  </fieldset>
                  <label>
                    Day seen
                    <input
                      type="date"
                      name="editSeenOn"
                      required
                      [max]="today"
                      [(ngModel)]="draft.seenOn"
                    />
                  </label>
                  <label>
                    Note
                    <textarea
                      name="editNote"
                      rows="2"
                      maxlength="2000"
                      [(ngModel)]="draft.note"
                    ></textarea>
                  </label>
                  <div class="filters">
                    <button type="submit" class="btn btn-primary" [disabled]="busy()">Save</button>
                    <button type="button" class="btn btn-secondary" (click)="editing.set(null)">
                      Cancel
                    </button>
                  </div>
                </form>
              } @else {
                <p>
                  <strong>{{ s.pest.name }}</strong> · {{ severityLabel(s.severity) }}
                  <span class="muted"> · {{ formatDay(s.seenOn) }}{{ plantingLabel(s) }}</span>
                </p>
                @if (s.note) {
                  <p>{{ s.note }}</p>
                }
                @if (s.recordedBy) {
                  <p class="muted">Recorded by {{ s.recordedBy }}</p>
                }
                @if (canEdit() && online()) {
                  <div class="filters">
                    <button
                      type="button"
                      class="btn btn-secondary"
                      [attr.aria-label]="'Change ' + s.pest.name + ' on ' + formatDay(s.seenOn)"
                      (click)="startChange(s)"
                    >
                      Change
                    </button>
                    @if (confirming() === s.id) {
                      <button
                        type="button"
                        class="btn btn-destructive"
                        [disabled]="busy()"
                        (click)="remove(s)"
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary"
                        (click)="confirming.set(null)"
                      >
                        Keep it
                      </button>
                    } @else {
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [attr.aria-label]="'Delete ' + s.pest.name + ' on ' + formatDay(s.seenOn)"
                        (click)="confirming.set(s.id)"
                      >
                        Delete
                      </button>
                    }
                  </div>
                }
              }
            </li>
          }
        </ul>
      }
      @if (canEdit()) {
        @if (!online()) {
          <p class="muted">Recording a pest needs a connection.</p>
        } @else if (recording()) {
          <og-pest-sighting-form
            [gardenId]="gardenId()"
            [bedId]="bedId()"
            [plantings]="plantings()"
            [pestId]="pestId()"
            (recorded)="onRecorded($event)"
            (closed)="recording.set(false)"
          />
        } @else {
          <button type="button" class="btn btn-secondary" (click)="recording.set(true)">
            Record a pest
          </button>
        }
      }
    </section>
  `,
})
export class PestSightingsPanel implements OnInit {
  private readonly api = inject(PestSightingsApiService);

  gardenId = input.required<string>();
  bedId = input.required<string>();
  plantings = input<BedPlantingOption[]>([]);
  canEdit = input(false);
  online = input(true);
  /** A catalog pest a Scout task named: the form opens with it chosen. */
  pestId = input<string | null>(null);

  readonly formatDay = formatDay;
  readonly today = localIso();
  readonly severities = (Object.keys(SEVERITY_LABELS) as PestSeverity[]).map((value) => ({
    value,
    label: SEVERITY_LABELS[value],
  }));

  sightings = signal<PestSightingDto[]>([]);
  loading = signal(true);
  error = signal('');
  busy = signal(false);
  recording = signal(false);
  editing = signal<string | null>(null);
  confirming = signal<string | null>(null);
  draft: { severity: PestSeverity; seenOn: string; note: string } = {
    severity: 'few',
    seenOn: '',
    note: '',
  };

  ngOnInit() {
    if (this.pestId() && this.canEdit()) this.recording.set(true);
    void this.load();
  }

  private async load() {
    try {
      this.sightings.set(await this.api.sightings(this.gardenId(), this.bedId()));
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not load the pests seen; try when online'));
    } finally {
      this.loading.set(false);
    }
  }

  severityLabel(severity: PestSeverity): string {
    return SEVERITY_LABELS[severity];
  }

  plantingLabel(s: PestSightingDto): string {
    const planting = this.plantings().find((p) => p.id === s.plantingId);
    return planting ? ` · on ${planting.name}` : '';
  }

  onRecorded(sighting: PestSightingDto) {
    this.sightings.update((list) => sortNewestFirst([sighting, ...list]));
  }

  startChange(s: PestSightingDto) {
    this.draft = { severity: s.severity, seenOn: s.seenOn, note: s.note ?? '' };
    this.error.set('');
    this.editing.set(s.id);
  }

  async saveChange(s: PestSightingDto) {
    if (!this.draft.seenOn || this.draft.seenOn > this.today) {
      this.error.set('Enter a day seen that is not in the future');
      return;
    }
    this.busy.set(true);
    try {
      const changed = await this.api.change(this.gardenId(), s.id, {
        severity: this.draft.severity,
        seenOn: this.draft.seenOn,
        note: this.draft.note.trim() || null,
      });
      this.sightings.update((list) =>
        sortNewestFirst(list.map((x) => (x.id === s.id ? changed : x))),
      );
      this.error.set('');
      this.editing.set(null);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not change the sighting; try when online'));
    } finally {
      this.busy.set(false);
    }
  }

  async remove(s: PestSightingDto) {
    this.busy.set(true);
    try {
      await this.api.remove(this.gardenId(), s.id);
      this.sightings.update((list) => list.filter((x) => x.id !== s.id));
      this.error.set('');
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not delete the sighting; try when online'));
    } finally {
      this.busy.set(false);
      this.confirming.set(null);
    }
  }
}

/** Newest day first, as the server lists them. */
function sortNewestFirst(list: PestSightingDto[]): PestSightingDto[] {
  return [...list].sort((a, b) => b.seenOn.localeCompare(a.seenOn));
}

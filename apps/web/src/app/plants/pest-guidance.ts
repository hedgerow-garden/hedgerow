import { Component, input } from '@angular/core';
import type { PestControlsDto, PestKind, PlantPestDto, ScoutStage } from '@hedgerow/shared-types';

const PEST_KIND_LABELS: Record<PestKind, string> = {
  insect: 'Insect',
  mite: 'Mite',
  disease: 'Disease',
};

const STAGE_LABELS: Record<ScoutStage, string> = {
  seedling: 'seedlings',
  vegetative: 'growing plants',
  flowering: 'flowering',
  fruiting: 'fruiting',
};

/** Steps that need no product first; organic products before conventional ones (ADR 0044). */
const CONTROL_GROUPS: ReadonlyArray<{ key: keyof PestControlsDto; title: string }> = [
  { key: 'cultural', title: 'Growing practices' },
  { key: 'physical', title: 'By hand or barrier' },
  { key: 'biological', title: 'Natural enemies' },
  { key: 'organic', title: 'Organic products' },
  { key: 'conventional', title: 'Conventional products' },
];

/**
 * One pest or disease: its signs, what to do about it anywhere, and the
 * regional timing and products for the member's place (ADR 0045). Shown on a
 * plant's page and after a sighting is recorded (ADR 0051).
 */
@Component({
  selector: 'og-pest-guidance',
  standalone: true,
  styles: `
    h3,
    h4 {
      margin-block: 0.5rem 0.25rem;
    }
    p {
      margin: 0.25rem 0;
    }
    .small {
      font-size: 0.875rem;
    }
  `,
  template: `
    @let p = pest();
    <h3>
      {{ p.name }}&ngsp;<span class="badge">{{ kindLabel(p.kind) }}</span>
    </h3>
    @if (p.scientificName) {
      <p class="muted small">
        <i>{{ p.scientificName }}</i>
      </p>
    }
    <p>{{ p.signs }}</p>
    <p class="muted small">Look for it on {{ stagesLabel(p) }}.</p>
    @for (group of controlGroups(p.controls); track group.title) {
      <h4>{{ group.title }}</h4>
      <ul>
        @for (step of group.steps; track step) {
          <li>{{ step }}</li>
        }
      </ul>
    }
    @if (p.region; as r) {
      <p class="muted small">{{ regionLabel(p) }}</p>
      <p><strong>When:</strong> {{ r.when }}</p>
      @if (r.threshold) {
        <p><strong>Act when:</strong> {{ r.threshold }}</p>
      }
      @for (group of controlGroups(r.controls); track group.title) {
        <h4>{{ group.title }}</h4>
        <ul>
          @for (step of group.steps; track step) {
            <li>{{ step }}</li>
          }
        </ul>
      }
      @if (!r.controls.organic.length) {
        <p class="muted small">
          This guidance names no organic product; the steps above are the organic options.
        </p>
      }
      @if (showConventional() && !r.controls.conventional.length) {
        <p class="muted small">This guidance names no conventional product.</p>
      }
      <p class="muted small">Source: {{ r.reference }}.</p>
    } @else {
      <p class="muted small">
        We have no timing or products for your country yet; the steps above apply anywhere.
      </p>
    }
  `,
})
export class PestGuidance {
  pest = input.required<PlantPestDto>();
  /** Conventional products are shown only on request (ADR 0044). */
  showConventional = input(false);

  kindLabel(kind: PestKind): string {
    return PEST_KIND_LABELS[kind];
  }

  stagesLabel(pest: PlantPestDto): string {
    return pest.scoutStages.map((s) => STAGE_LABELS[s]).join(', ');
  }

  controlGroups(controls: PestControlsDto) {
    return CONTROL_GROUPS.filter((g) => g.key !== 'conventional' || this.showConventional())
      .map((g) => ({ title: g.title, steps: controls[g.key] }))
      .filter((g) => g.steps.length > 0);
  }

  /** Where the guidance is from; said plainly when it is not from the member's country. */
  regionLabel(pest: PlantPestDto): string {
    const r = pest.region;
    if (!r) return '';
    const zones = r.zones
      ? ` (zone${r.zones.min === r.zones.max ? ` ${r.zones.min}` : `s ${r.zones.min}–${r.zones.max}`})`
      : '';
    return pest.regionMatch === 'nearest'
      ? `Guidance from ${r.where}${zones}, the nearest we have: add your property's address to get guidance for its country.`
      : `Guidance for ${r.where}${zones}.`;
  }
}

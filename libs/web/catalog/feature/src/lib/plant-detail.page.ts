import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  formatSeedsPerGram,
  formatSpacing,
  formatTemperature,
  formatTemperatureRange,
} from '@hedgerow/units';
import type { CatalogCompanionDto, PlantDetailDto, PlantVarietyDto } from '@hedgerow/shared-types';
import { plantName, ROOTSTOCK_LABELS, ROOTSTOCKS } from '@hedgerow/shared-types';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import { FavoritesApiService, PlantsApiService } from '@hedgerow/web-catalog-data-access';
import { NoticeService, PlantIcon } from '@hedgerow/web-shared-ui';
import { SowingTimeline } from './sowing-timeline';
import { PestGuidance } from '@hedgerow/web-catalog-ui';
import { rootstockGrowthFacts } from '@hedgerow/garden-layout';

const EVIDENCE_LABELS: Record<CatalogCompanionDto['evidence'], string> = {
  research: 'Research',
  extension: 'Extension guidance',
  traditional: 'Traditional',
};

const BENEFIT_LABELS: Record<CatalogCompanionDto['benefits'][number], string> = {
  'deters-pests': 'deters pests',
  'trap-crop': 'trap crop',
  'attracts-beneficials': 'draws beneficial insects',
  'attracts-pollinators': 'draws pollinators',
  'fixes-nitrogen': 'fixes nitrogen',
  support: 'support to climb',
  shade: 'shade',
  'ground-cover': 'ground cover',
  competes: 'competes',
  'suppresses-growth': 'suppresses growth',
  'shares-pests': 'shares pests',
};

@Component({
  standalone: true,
  imports: [RouterLink, SowingTimeline, PlantIcon, PestGuidance],
  styles: `
    .companion-list {
      list-style: none;
      padding: 0;
    }
    .companion-list li {
      margin-block: 0.75rem;
    }
    .companion-list .badge {
      margin-inline-start: 0.5rem;
    }
    .companion-list p {
      margin: 0.25rem 0 0;
    }
    .pest-list {
      list-style: none;
      padding: 0;
    }
    .pest-list > li {
      margin-block: 1.25rem;
    }
    .small {
      font-size: 0.875rem;
    }
    .plant-title {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }
  `,
  template: `
    <p class="back-link"><a routerLink="/plants">Back to catalog</a></p>
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (plant(); as p) {
      <h2 class="plant-title">
        <og-plant-icon [plantType]="p.plantType" [cropId]="p.cropId" />
        {{ p.commonName }}
      </h2>
      <p class="muted">
        {{ p.species }}
        @if (p.cultivar) {
          · Variety {{ p.cultivar }}
        }
      </p>
      @if (p.status === 'deprecated') {
        <p class="banner">
          <strong>No longer offered.</strong>
          {{ p.retiredReason ?? 'It has left the plant catalog.' }}
          @if (p.replacement; as r) {
            Grow <a [routerLink]="['/plants', r.id]">{{ plantName(r) }}</a> instead; a planting of
            this one can switch to it on Plantings.
          }
        </p>
      }
      <dl class="plant-facts">
        <dt>Type</dt>
        <dd>{{ p.plantType }}</dd>
        <dt>Zones</dt>
        <dd>{{ p.zoneMin }}–{{ p.zoneMax }}</dd>
        <dt>Sun</dt>
        <dd>{{ p.sunRequirements ?? 'Unavailable' }}</dd>
        <dt>Water</dt>
        <dd>{{ p.waterNeeds ?? 'Unavailable' }}</dd>
        <dt>Days to maturity</dt>
        <dd>{{ p.daysToMaturity ?? 'Unavailable' }}</dd>
        @if (p.sowingTemperature; as t) {
          @if (t.minC != null && t.maxC != null) {
            <dt>Grows in</dt>
            <dd>{{ formatTemperatureRange(t.minC, t.maxC, units()) }}</dd>
          }
          @if (t.minSoilC != null) {
            <dt>Soil to sow</dt>
            <dd>{{ formatTemperature(t.minSoilC, units()) }} or warmer</dd>
          }
        }
        @if (p.soilPh; as ph) {
          <dt>Soil pH</dt>
          <dd>{{ ph.min.toFixed(1) }}–{{ ph.max.toFixed(1) }}</dd>
        }
        @if (p.seeding; as seed) {
          @if (seed.seedsPerGram; as perGram) {
            <dt>Seeds per gram</dt>
            <dd>{{ formatSeedsPerGram(perGram) }}</dd>
          }
          @if (seed.minGerminationPercent != null) {
            <dt>Germination</dt>
            <dd>At least {{ seed.minGerminationPercent }}% (the US legal minimum for seed sold)</dd>
          }
          @if (seed.viabilityYears != null) {
            <dt>Seed keeps</dt>
            <dd>
              {{ seed.viabilityYears }} {{ seed.viabilityYears === 1 ? 'year' : 'years' }} stored
              cool and dry
            </dd>
          }
        }
        @if (p.cropCoefficients; as kc) {
          <dt>Crop coefficient</dt>
          <dd>
            {{ kc.initial.toFixed(2) }} young, {{ kc.mid.toFixed(2) }} at full growth,
            {{ kc.end.toFixed(2) }} at harvest
          </dd>
          @if (kc.stageDays; as d) {
            <dt>Growth stages</dt>
            <dd>
              {{ d.initial }} days young, {{ d.development }} growing, {{ d.mid }} at full growth,
              {{ d.late }} ripening
            </dd>
          }
        }
        <dt>Spacing</dt>
        <dd>
          {{ p.spacingInches != null ? formatSpacing(p.spacingInches, units()) : 'Unavailable' }}
        </dd>
        @for (r of rootstockFacts(p); track r.label) {
          <dt>{{ r.label }} rootstock</dt>
          <dd>{{ r.facts }}</dd>
        }
      </dl>
      <button
        type="button"
        class="btn btn-primary"
        (click)="toggleFavorite()"
        [attr.aria-busy]="notices.busyMap().has('favorite') || null"
        [disabled]="notices.busyMap().has('favorite')"
      >
        {{ p.isFavorite ? 'Remove favorite' : 'Save favorite' }}
      </button>
      @if (pending()) {
        <span class="badge">Pending sync</span>
      }
      <og-sowing-timeline [plant]="p" />
      @if (p.varieties.length) {
        <section class="varieties" aria-labelledby="varieties-heading">
          <h2 id="varieties-heading">{{ p.cultivar ? 'Other varieties' : 'Varieties' }}</h2>
          <ul class="card-list">
            @for (v of p.varieties; track v.id) {
              <li class="row">
                <a [routerLink]="['/plants', v.id]">{{ plantName(v) }}</a>
                @if (varietyFacts(v); as facts) {
                  <span class="muted">{{ facts }}</span>
                }
              </li>
            }
          </ul>
        </section>
      }
      @if (p.companions.length) {
        <section class="companions" aria-labelledby="companions-heading">
          <h2 id="companions-heading">Companions</h2>
          <p class="muted">
            Advice from research trials and extension guidance; it never stops you planting.
            @if (p.companionZones.length) {
              Pairs shown near zone {{ p.companionZones.join(', ') }} (your properties) come first.
            }
          </p>
          @for (group of companionGroups(p); track group.title) {
            <h3>{{ group.title }}</h3>
            <ul class="companion-list">
              @for (c of group.pairs; track c.cropId) {
                <li>
                  <strong>{{ c.name }}</strong>&ngsp;<span class="badge">{{
                    evidenceLabel(c.evidence)
                  }}</span>
                  <span class="muted"> · {{ benefitsLabel(c.benefits) }}</span>
                  <p>{{ c.reason }}</p>
                  <p class="muted small">
                    Shown in {{ placesLabel(c) }}.
                    @if (c.reference) {
                      Source: {{ c.reference }}.
                    }
                  </p>
                </li>
              }
            </ul>
          }
        </section>
      }
      @if (p.pests.length) {
        <section class="pests" aria-labelledby="pests-heading">
          <h2 id="pests-heading">Pests and diseases</h2>
          <p class="muted">
            Common problems for this crop, not a complete list. Try the steps that need no product
            first; organic products are shown before any other.
          </p>
          <label>
            <input
              type="checkbox"
              [checked]="showConventional()"
              (change)="auth.setShowConventional(!showConventional())"
            />
            Show conventional options
          </label>
          <ul class="pest-list">
            @for (pest of p.pests; track pest.id) {
              <li>
                <og-pest-guidance [pest]="pest" [showConventional]="showConventional()" />
              </li>
            }
          </ul>
          <p class="muted small">
            The label is the law: follow it, and choose products labelled for organic use.
          </p>
        </section>
      }
    } @else {
      <p class="muted">Plant unavailable offline or not found.</p>
    }
  `,
})
export class PlantDetailPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(PlantsApiService);
  private readonly favorites = inject(FavoritesApiService);
  readonly notices = inject(NoticeService);
  readonly auth = inject(AuthApiService);
  readonly units = this.auth.units;
  readonly formatSeedsPerGram = formatSeedsPerGram;
  readonly formatSpacing = formatSpacing;
  readonly plantName = plantName;
  readonly formatTemperature = formatTemperature;
  readonly formatTemperatureRange = formatTemperatureRange;
  plant = signal<PlantDetailDto | null>(null);
  pending = signal(false);
  loading = signal(true);
  /** Conventional products are shown only on request (ADR 0044). */
  /** Remembered for the member (ADR 0044, #344). */
  readonly showConventional = this.auth.showConventional;
  /** The plant being shown; a slower earlier load must not replace it. */
  private current = '';

  ngOnInit() {
    // A variety link opens another plant on this same page.
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      if (id) void this.load(id);
      else this.loading.set(false);
    });
  }

  async load(id: string) {
    this.current = id;
    this.loading.set(true);
    this.pending.set(false);
    try {
      const detail = await this.api.detail(id);
      if (this.current === id) this.plant.set(detail);
    } finally {
      if (this.current === id) this.loading.set(false);
    }
  }

  /** What tells a variety apart at a glance: days to maturity and spacing. */
  /**
   * A tree's spacing on each rootstock class, its height and years to first
   * fruit (#397), and the crop coefficients the water balance uses for it
   * where they differ by rootstock (#390).
   */
  rootstockFacts(p: PlantDetailDto): Array<{ label: string; facts: string }> {
    return ROOTSTOCKS.flatMap((sizeClass) => {
      const spacing = p.rootstockSpacingInches?.[sizeClass];
      const kc = p.rootstockCropCoefficients?.[sizeClass];
      const facts = [
        spacing != null ? `${formatSpacing(spacing, this.units())} apart` : null,
        ...rootstockGrowthFacts(p.rootstockGrowth?.[sizeClass], this.units()),
        kc
          ? `crop coefficient ${kc.initial.toFixed(2)} young, ${kc.mid.toFixed(2)} at full growth, ${kc.end.toFixed(2)} at harvest`
          : null,
      ].filter((f): f is string => f !== null);
      return facts.length ? [{ label: ROOTSTOCK_LABELS[sizeClass], facts: facts.join('; ') }] : [];
    });
  }

  varietyFacts(v: PlantVarietyDto): string {
    return [
      v.daysToMaturity != null ? `${v.daysToMaturity} days` : null,
      v.spacingInches != null ? `${formatSpacing(v.spacingInches, this.units())} apart` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  companionGroups(p: PlantDetailDto) {
    const all = p.companions ?? [];
    return [
      { title: 'Grows well with', pairs: all.filter((c) => c.kind === 'helps') },
      { title: 'Keep apart from', pairs: all.filter((c) => c.kind === 'hinders') },
    ].filter((group) => group.pairs.length > 0);
  }

  evidenceLabel(evidence: CatalogCompanionDto['evidence']): string {
    return EVIDENCE_LABELS[evidence];
  }

  benefitsLabel(benefits: CatalogCompanionDto['benefits']): string {
    return benefits.map((b) => BENEFIT_LABELS[b]).join(', ');
  }

  placesLabel(c: CatalogCompanionDto): string {
    return c.shownIn
      .map((place) =>
        place.zones
          ? `${place.where} (zone${place.zones.min === place.zones.max ? ` ${place.zones.min}` : `s ${place.zones.min}–${place.zones.max}`})`
          : place.where,
      )
      .join('; ');
  }

  async toggleFavorite() {
    const p = this.plant();
    if (!p) return;
    await this.notices.run('favorite', async () => {
      try {
        if (p.isFavorite) {
          this.pending.set(await this.favorites.remove(p.id));
          this.plant.set({ ...p, isFavorite: false });
          this.notices.success('Favorite removed');
        } else {
          this.pending.set(await this.favorites.add(p.id));
          this.plant.set({ ...p, isFavorite: true });
          this.notices.success('Favorite saved');
        }
      } catch {
        this.notices.error('Could not update favorite');
      }
    });
  }
}

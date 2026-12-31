import { Component, computed, input } from '@angular/core';
import { bedSeedNeeds, type SeedNeed } from '@hedgerow/garden-layout';
import { plantName, type LayoutPlantingDto } from '@hedgerow/shared-types';
import { formatSeedGrams } from '@hedgerow/units';

/**
 * How much seed a bed's direct-seed plantings still need, by crop or variety
 * (#307). Nothing shows while none waits to be sown.
 */
@Component({
  selector: 'og-seed-to-sow',
  standalone: true,
  template: `
    @if (needs().length) {
      <section class="seed-to-sow" aria-labelledby="seed-to-sow-heading">
        <h3 id="seed-to-sow-heading">Seed to sow</h3>
        <ul class="card-list">
          @for (need of needs(); track need.plantId) {
            <li>{{ line(need) }}</li>
          }
        </ul>
        @if (allowsForGermination()) {
          <p class="muted">
            Allows for the US minimum germination for each crop; fresh seed usually does better.
          </p>
        }
      </section>
    }
  `,
})
export class SeedToSow {
  /** The bed's plantings. */
  plantings = input<LayoutPlantingDto[]>([]);
  readonly needs = computed(() => bedSeedNeeds(this.plantings()));
  readonly allowsForGermination = computed(() =>
    this.needs().some((need) => need.germinationPercent !== null),
  );

  line(need: SeedNeed): string {
    const plants = need.plants === 1 ? '1 plant' : `${need.plants} plants`;
    const seeds = `${need.seeds.toLocaleString('en-US')} ${need.seeds === 1 ? 'seed' : 'seeds'}`;
    const weight = need.grams === null ? '' : ` (${formatSeedGrams(need.grams)})`;
    return `${plantName(need)}: ${plants}, about ${seeds}${weight}`;
  }
}

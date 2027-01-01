import type { LayoutPlantingDto } from '@hedgerow/shared-types';

/** The seed one crop or variety in a bed still needs sowing. */
export interface SeedNeed {
  plantId: string;
  commonName: string;
  cultivar: string | null;
  /** Its direct-seed plantings in the bed not yet sown. */
  plants: number;
  /** Seeds to sow, allowing for the germination minimum. */
  seeds: number;
  /** Grams of seed; `null` when the catalog has no seeds per gram for it. */
  grams: number | null;
  /** The germination allowed for, in percent; `null` when the catalog has none. */
  germinationPercent: number | null;
}

/**
 * Seeds to sow so that enough come up for some plants.
 *
 * @param germinationPercent - The share of seed expected to come up, 1 to 100;
 *   `null` when unknown, which counts one seed per plant.
 */
export function seedsToSow(plants: number, germinationPercent: number | null): number {
  // ponytail: one seed per plant that comes up. Sowing two or three to a spot
  // and thinning is not counted; a per-crop seeds-per-spot would add it
  // (hedgerow-data#189).
  return Math.ceil((plants * 100) / (germinationPercent ?? 100));
}

/**
 * The seed a bed's direct-seed plantings still need, one entry per plant (a
 * variety's seed is bought apart from its crop's), A to Z. Transplants and
 * plantings already sown are left out.
 *
 * Grams use the fewest seeds per gram the catalog gives, so the weight is
 * enough whichever seed lot is bought.
 *
 * @param plantings - The bed's plantings.
 * @returns Empty when nothing in the bed is waiting to be sown.
 */
export function bedSeedNeeds(
  plantings: ReadonlyArray<
    Pick<
      LayoutPlantingDto,
      'plantId' | 'commonName' | 'cultivar' | 'startMethod' | 'plantedOn' | 'seeding'
    >
  >,
): SeedNeed[] {
  const byPlant = new Map<string, { planting: (typeof plantings)[number]; plants: number }>();
  for (const planting of plantings) {
    if (planting.startMethod !== 'direct_seed' || planting.plantedOn) continue;
    const entry = byPlant.get(planting.plantId);
    if (entry) entry.plants += 1;
    else byPlant.set(planting.plantId, { planting, plants: 1 });
  }
  return [...byPlant.values()]
    .map(({ planting, plants }) => {
      const germinationPercent = planting.seeding?.minGerminationPercent ?? null;
      const seeds = seedsToSow(plants, germinationPercent);
      const perGram = planting.seeding?.seedsPerGram?.min;
      return {
        plantId: planting.plantId,
        commonName: planting.commonName,
        cultivar: planting.cultivar,
        plants,
        seeds,
        grams: perGram ? seeds / perGram : null,
        germinationPercent,
      };
    })
    .sort(
      (a, b) =>
        a.commonName.localeCompare(b.commonName) ||
        (a.cultivar ?? '').localeCompare(b.cultivar ?? ''),
    );
}

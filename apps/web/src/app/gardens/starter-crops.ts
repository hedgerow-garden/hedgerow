import type { PlantSummaryDto } from '@hedgerow/shared-types';

/**
 * Crops a first-year household does well with, by dataset crop id, easiest
 * first. ponytail: a hand-picked list; with use data, rank by what households
 * here actually grow.
 */
export const STARTER_CROP_IDS = [
  'tomato',
  'lettuce',
  'bush-bean',
  'radish',
  'basil',
  'summer-squash',
  'pea',
  'carrot',
  'cucumber',
  'kale',
  'sweet-pepper',
  'spinach',
  'potato',
  'garlic',
  'onion',
  'strawberry',
];

/**
 * Starter crops for a property: each crop's own catalog entry (not a
 * variety) that grows in its zone, once each, those that can be sown this
 * week first.
 */
export function starterCrops(
  catalog: PlantSummaryDto[],
  zone: number | null,
  sowableIds: ReadonlySet<string>,
  limit = 12,
): PlantSummaryDto[] {
  const rank = new Map(STARTER_CROP_IDS.map((id, i) => [id, i]));
  const seen = new Set<string>();
  const picked = catalog.flatMap((plant) => {
    const cropId = plant.cultivar == null ? plant.cropId : null;
    const order = cropId == null ? undefined : rank.get(cropId);
    const fits = zone == null || (plant.zoneMin <= zone && zone <= plant.zoneMax);
    // One entry per crop, should the catalog hold two for it.
    if (cropId == null || order === undefined || !fits || seen.has(cropId)) return [];
    seen.add(cropId);
    return [{ plant, order }];
  });
  picked.sort(
    (a, b) =>
      Number(sowableIds.has(b.plant.id)) - Number(sowableIds.has(a.plant.id)) || a.order - b.order,
  );
  return picked.slice(0, limit).map(({ plant }) => plant);
}

import {
  ROOTSTOCK_LABELS,
  ROOTSTOCKS,
  type BedGeometryDto,
  type GardenLayoutDto,
  type LayoutPlantingDto,
  type NamedRootstockDto,
  type Rootstock,
  type RootstockChoice,
  type RootstockClassGrowthDto,
  type RootstockGrowthDto,
  type Units,
  type RootstockSpacingDto,
} from '@hedgerow/shared-types';
import { formatHeightRange, INCHES_PER_FOOT } from '@hedgerow/units';
import { bedPlanSize } from './rotate';

/** A tree's rootstocks as the catalog gives them. */
interface TreeRootstocks {
  spacingInches: number | null;
  rootstockSpacingInches?: RootstockSpacingDto | null;
  namedRootstocks?: NamedRootstockDto[] | null;
}

/** One group of rootstocks to pick from: a size class, then its named rootstocks. */
export interface RootstockOptionGroup {
  sizeClass: Rootstock;
  label: string;
  options: Array<{ value: string; label: string }>;
}

/**
 * Every rootstock a tree can be planted on, grouped by size class from dwarf
 * to standard: the class itself first, for a rootstock not known by name,
 * then the crop's named ones with their size where the catalog gives it.
 */
export function rootstockOptions(
  plant: Pick<TreeRootstocks, 'namedRootstocks'>,
): RootstockOptionGroup[] {
  return ROOTSTOCKS.map((sizeClass) => ({
    sizeClass,
    label: ROOTSTOCK_LABELS[sizeClass],
    options: [
      { value: ROOTSTOCK_LABELS[sizeClass], label: `${ROOTSTOCK_LABELS[sizeClass]}, name unknown` },
      ...(plant.namedRootstocks ?? [])
        .filter((r) => r.sizeClass === sizeClass)
        .map((r) => ({ value: r.name, label: namedLabel(r) })),
    ],
  }));
}

function namedLabel(r: NamedRootstockDto): string {
  if (!r.sizePercent) return r.name;
  const { min, max } = r.sizePercent;
  return `${r.name} (${min === max ? min : `${min}–${max}`}% of standard)`;
}

/**
 * What a rootstock asks of the household for staking.
 *
 * @returns `null` when it needs no staking, or no named rootstock is chosen.
 */
export function rootstockSupportNote(choice: RootstockChoice | null): string | null {
  switch (choice?.named?.support) {
    case 'always':
      return 'Stake or trellis it for life.';
    case 'young':
      return 'Stake it while it is young.';
    default:
      return null;
  }
}

/**
 * A warning that a tree may not survive the property's winters: the property
 * is colder than the less hardy of the crop and its named rootstock. Advice,
 * never a block.
 *
 * @param input - The tree's name, to start the warning with; its chosen
 *   rootstock; the crop's coldest USDA zone (null when unknown); and the
 *   property's USDA zone (null when not set).
 * @returns `null` when the tree is hardy there, the property has no zone, or
 *   no named rootstock with a zone is chosen.
 * @see ADR 0052
 */
export function rootstockHardinessNote(input: {
  name: string;
  choice: RootstockChoice | null;
  cropZoneMin: number | null | undefined;
  propertyZone: number | null | undefined;
}): string | null {
  const named = input.choice?.named;
  if (named?.minZone == null || input.propertyZone == null) return null;
  const hardyTo = Math.max(named.minZone, input.cropZoneMin ?? named.minZone);
  if (input.propertyZone >= hardyTo) return null;
  return `${input.name} on ${named.name} is hardy to zone ${hardyTo}; this property is zone ${input.propertyZone}, so it may not survive the winter.`;
}

/**
 * A rootstock class's mature height and years to first fruit, as short
 * phrases: ["8–14 ft tall", "first fruit in 2–3 years"].
 *
 * @returns An empty list when the class has neither.
 */
export function rootstockGrowthFacts(
  growth: RootstockClassGrowthDto | null | undefined,
  units: Units,
): string[] {
  return [
    growth?.heightM ? `${formatHeightRange(growth.heightM, units)} tall` : null,
    growth?.yearsToFruit ? `first fruit in ${yearsText(growth.yearsToFruit)}` : null,
  ].filter((fact): fact is string => fact !== null);
}

/**
 * How tall a tree grows on its rootstock and how soon it fruits, from its
 * size class: "About 8–14 ft tall; first fruit in 2–3 years."
 *
 * @param growth - The crop's height and years to fruit by rootstock class.
 * @returns `null` when no rootstock is chosen, or its class has neither.
 * @see ADR 0052
 */
export function rootstockGrowthNote(
  choice: RootstockChoice | null,
  growth: RootstockGrowthDto | null | undefined,
  units: Units,
): string | null {
  const byClass = choice ? growth?.[choice.sizeClass] : null;
  const text = rootstockGrowthFacts(byClass, units).join('; ');
  if (!text) return null;
  return byClass?.heightM ? `About ${text}.` : `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** "2–3 years", "4 years", or "1 year". */
function yearsText(years: { min: number; max: number }): string {
  if (years.min === years.max) return `${years.min} year${years.min === 1 ? '' : 's'}`;
  return `${years.min}–${years.max} years`;
}

/**
 * A tree's spacing on a rootstock: the named rootstock's own, else its size
 * class's, else the crop's catalog spacing.
 */
export function treeSpacingInches(plant: TreeRootstocks, choice: RootstockChoice): number | null {
  return (
    choice.named?.spacingInches ??
    plant.rootstockSpacingInches?.[choice.sizeClass] ??
    plant.spacingInches
  );
}

/**
 * A one-tree bed sized to the tree's spacing, in whole feet as a planting's
 * spacing is stored, around the same center.
 *
 * @param spacingInches - The tree's spacing, in inches.
 * @returns The new shape and spacing in feet; `shiftX` and `shiftY`, in the
 *   bed's own inches, move plantings already in it so they keep their place
 *   on the plan.
 */
export function sizeTreeBed(geometry: BedGeometryDto, spacingInches: number) {
  const spacingFeet = Math.max(1, Math.round(spacingInches / INCHES_PER_FOOT));
  const size = spacingFeet * INCHES_PER_FOOT;
  const before = bedPlanSize(geometry);
  return {
    spacingFeet,
    geometry: {
      ...geometry,
      originXInches: Math.round(geometry.originXInches + (before.width - size) / 2),
      originYInches: Math.round(geometry.originYInches + (before.height - size) / 2),
      lengthInches: size,
      widthInches: size,
    },
    shiftX: Math.round((size - geometry.lengthInches) / 2),
    shiftY: Math.round((size - geometry.widthInches) / 2),
  };
}

/**
 * The layout with a tree in the middle of a bed, the bed sized to the tree's
 * spacing as {@link sizeTreeBed} sizes it, and everything else in the bed kept
 * in its place on the plan. The tree is added if the layout does not have it
 * yet, else replaced.
 *
 * @param spacingInches - The tree's spacing, in inches.
 * @returns The layout as it was if the bed has no shape.
 */
export function plantTreeInBed(
  layout: GardenLayoutDto,
  bedId: string,
  tree: LayoutPlantingDto,
  spacingInches: number,
): GardenLayoutDto {
  const geometry = layout.beds.find((b) => b.id === bedId)?.geometry;
  if (!geometry) return layout;
  const sized = sizeTreeBed(geometry, spacingInches);
  const middle = sized.geometry.lengthInches / 2;
  const placed: LayoutPlantingDto = {
    ...tree,
    bedId,
    spacingFeet: sized.spacingFeet,
    spacingInches: sized.spacingFeet * INCHES_PER_FOOT,
    placement: { plantingId: tree.id, bedId, xInches: middle, yInches: middle },
  };
  const others = layout.plantings
    .filter((p) => p.id !== tree.id)
    .map((p) =>
      p.placement?.bedId === bedId
        ? {
            ...p,
            placement: {
              ...p.placement,
              xInches: p.placement.xInches + sized.shiftX,
              yInches: p.placement.yInches + sized.shiftY,
            },
          }
        : p,
    );
  return {
    ...layout,
    beds: layout.beds.map((b) => (b.id === bedId ? { ...b, geometry: sized.geometry } : b)),
    plantings: [placed, ...others],
  };
}

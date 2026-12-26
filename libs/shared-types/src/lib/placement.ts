import { z } from 'zod';
import type { PlantType } from './plant';

export const AREA_KINDS = ['vegetable', 'fruit', 'greenhouse'] as const;
/** A typed area of a property: vegetable garden, fruit garden, or greenhouse. */
export const areaKindSchema = z.enum(AREA_KINDS).meta({ id: 'AreaKind' });
/** A typed area of a property: vegetable garden, fruit garden, or greenhouse. */
export type AreaKind = z.infer<typeof areaKindSchema>;

/** Whether a bed is raised or in the ground. */
export const bedSiteSchema = z.enum(['raised', 'in_ground']).meta({ id: 'BedSite' });
/** Whether a bed is raised or in the ground. */
export type BedSite = z.infer<typeof bedSiteSchema>;

/**
 * A bed's shape in a fruit garden: `tree` holds one tree (with underplanting),
 * `berry` is a row of canes, bushes, or vines. Vegetable beds have none.
 */
export const bedStationSchema = z.enum(['tree', 'berry']).meta({ id: 'BedStation' });
/** A bed's shape in a fruit garden; see {@link bedStationSchema}. */
export type BedStation = z.infer<typeof bedStationSchema>;

export const MULCHES = [
  'none',
  'wood_chips',
  'straw',
  'leaves',
  'compost',
  'paper',
  'plastic',
] as const;
/** What covers a bed's soil. */
export const mulchSchema = z.enum(MULCHES).meta({ id: 'Mulch' });
/** What covers a bed's soil. */
export type Mulch = z.infer<typeof mulchSchema>;

export const MULCH_LABELS: Record<Mulch, string> = {
  none: 'No mulch',
  wood_chips: 'Wood chips',
  straw: 'Straw',
  leaves: 'Leaves',
  compost: 'Compost',
  paper: 'Paper',
  plastic: 'Plastic',
};

/** A stored mulch as a known kind; anything else reads as none. */
export function mulchOrNone(value: string | null | undefined): Mulch {
  return (MULCHES as readonly string[]).includes(value ?? '') ? (value as Mulch) : 'none';
}

const HERBACEOUS: readonly PlantType[] = ['vegetable', 'herb', 'flower', 'fruit'];

/**
 * What each area type takes. Plant types already put habit first (an herb of
 * any habit is an herb; a tree, shrub, cane, or woody vine is that whatever
 * its use), so the rule is a list. A new area type is one entry here.
 */
export const AREA_TYPES: Record<AreaKind, { name: string; accepts: readonly PlantType[] }> = {
  // Herbaceous plants, perennials such as asparagus and strawberries included.
  vegetable: { name: 'a vegetable garden', accepts: HERBACEOUS },
  // Woody fruit (one tree per tree bed; rows of canes, bushes, and vines),
  // with herbaceous underplanting.
  fruit: { name: 'a fruit garden', accepts: ['tree', 'cane', 'shrub', 'vine', ...HERBACEOUS] },
  // Seedlings in trays.
  greenhouse: { name: 'a greenhouse', accepts: HERBACEOUS },
};

const WOODY: readonly string[] = ['tree', 'cane', 'shrub', 'vine'];

/** The area a bed belongs to, from how it was created. */
export function areaKindFor(station: BedStation | null | undefined): AreaKind {
  return station ? 'fruit' : 'vegetable';
}

/**
 * The area type that decides what a bed takes: its area's, from the server.
 * A bed drafted offline and not saved yet has none, so its station says
 * which area it will go in, as when it is created.
 */
export function bedAreaKind(bed: {
  areaKind?: AreaKind | null;
  station?: BedStation | null;
}): AreaKind {
  return bed.areaKind ?? areaKindFor(bed.station);
}

/**
 * A bed's station in an area of this kind: a fruit garden keeps the bed's own
 * (a tree bed when it has none), anything else has none.
 */
export function stationFor(kind: AreaKind, current?: BedStation | null): BedStation | null {
  return kind === 'fruit' ? (current ?? 'tree') : null;
}

/** A picker may offer this plant for an area. Occupancy is checked on save. */
export function allowsPlant(area: AreaKind, plantType: string): boolean {
  return (AREA_TYPES[area].accepts as readonly string[]).includes(plantType);
}

/** Where a plant goes when this area will not take it. */
export function homeFor(plantType: string): AreaKind {
  return WOODY.includes(plantType) ? 'fruit' : 'vegetable';
}

/**
 * A planting's life: what was asked for, else a tree, else perennial for
 * woody plants and herbaceous perennials (asparagus, rhubarb), else annual.
 */
export function lifeForPlant(
  plantType: string,
  requested?: string | null,
  perennial?: boolean | null,
): 'annual' | 'perennial' | 'tree' {
  if (requested === 'annual' || requested === 'perennial' || requested === 'tree') return requested;
  if (plantType === 'tree') return 'tree';
  if (WOODY.includes(plantType) || perennial) return 'perennial';
  return 'annual';
}

/** Moving a tray start onto a bed clears the tray. */
export function plantOutPatch(bedId: string): { bedId: string; trayId: null } {
  return { bedId, trayId: null };
}

/**
 * Why a plant may not go in a bed: a mismatch with the area type is a hard
 * gate, like spacing.
 *
 * @param existing - The plantings already in the bed.
 * @param station - The bed's station; a tree bed holds one tree.
 * @returns A message to show the household, or null when the plant may go there.
 */
export function placementRefusal(
  area: AreaKind,
  plantType: string,
  existing: { plantType: string }[],
  station?: BedStation | null,
): string | null {
  if (!allowsPlant(area, plantType)) {
    const home = AREA_TYPES[homeFor(plantType)].name;
    return `${PLANT_TYPE_NAMES[plantType as PlantType] ?? 'This plant'} belongs in ${home}`;
  }
  if (
    station === 'tree' &&
    plantType === 'tree' &&
    existing.some((row) => row.plantType === 'tree')
  ) {
    return 'A tree bed holds one tree';
  }
  return null;
}

const PLANT_TYPE_NAMES: Partial<Record<PlantType, string>> = {
  tree: 'A tree',
  shrub: 'A fruit bush',
  cane: 'Cane fruit',
  vine: 'A fruiting vine',
};

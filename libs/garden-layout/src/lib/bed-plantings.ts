import type { LayoutPlantingDto, PlantSummaryDto } from '@hedgerow/shared-types';
import { ROOTSTOCK_LABELS, rootstockChoice } from '@hedgerow/shared-types';
import { treeSpacingInches } from './tree-bed';

type CatalogPlant = Pick<
  PlantSummaryDto,
  | 'id'
  | 'commonName'
  | 'species'
  | 'cultivar'
  | 'plantType'
  | 'family'
  | 'spacingInches'
  | 'rootstockSpacingInches'
  | 'namedRootstocks'
>;

function catalogFields(plant: CatalogPlant, id: string, bedId: string) {
  return {
    id,
    plantId: plant.id,
    commonName: plant.commonName,
    species: plant.species,
    cultivar: plant.cultivar,
    plantType: plant.plantType,
    family: plant.family ?? null,
    status: 'active',
    bedId,
    startMethod: 'direct_seed',
    indoorStartedOn: null,
  } as const;
}

/**
 * A new direct seed of a catalog plant, at a point in a bed.
 *
 * @param options - `at` is the point in the bed's own inches, from its top-left
 *   corner.
 */
export function directSeedPlanting(
  plant: CatalogPlant,
  options: { id: string; bedId: string; at: { x: number; y: number } },
): LayoutPlantingDto {
  const { id, bedId, at } = options;
  return {
    ...catalogFields(plant, id, bedId),
    spacingInches: plant.spacingInches,
    placement: { plantingId: id, bedId, xInches: at.x, yInches: at.y },
  };
}

/**
 * A new tree for a tree bed, on the rootstock asked for, or semi-dwarf when
 * the tree is not sold on that one. Its spacing is the rootstock's.
 *
 * @param options - `rootstock` is a rootstock by name: a size class or a named
 *   one.
 * @returns `null` when the tree has no spacing for either rootstock.
 */
export function treePlanting(
  plant: CatalogPlant,
  options: { id: string; bedId: string; rootstock: string },
): LayoutPlantingDto | null {
  const choice =
    rootstockChoice(plant, options.rootstock) ?? rootstockChoice(plant, ROOTSTOCK_LABELS.semiDwarf);
  const spacing = choice && treeSpacingInches(plant, choice);
  if (!choice || spacing == null) return null;
  return {
    ...catalogFields(plant, options.id, options.bedId),
    spacingInches: spacing,
    spacingFeet: null,
    rootstock: choice.name,
    rootstockSpacingInches: plant.rootstockSpacingInches ?? null,
    namedRootstocks: plant.namedRootstocks ?? null,
    life: 'tree',
    placement: null,
  };
}

/** Transplants not yet in a bed. */
export function waitingTransplants(plantings: readonly LayoutPlantingDto[]): LayoutPlantingDto[] {
  return plantings.filter((p) => p.startMethod === 'transplant' && p.placement === null);
}

/**
 * Planned direct seeds a bed can take: picked for the season, not sown, in no
 * tray, and not on any bed's plan, unless already meant for this bed.
 *
 * @see ADR 0040
 */
export function plannedForBed(
  plantings: readonly LayoutPlantingDto[],
  bedId: string,
): LayoutPlantingDto[] {
  return plantings.filter(
    (p) =>
      p.startMethod === 'direct_seed' &&
      p.placement === null &&
      !p.plantedOn &&
      !p.trayId &&
      (p.bedId === null || p.bedId === bedId),
  );
}

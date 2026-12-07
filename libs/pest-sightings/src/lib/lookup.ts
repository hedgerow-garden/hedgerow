import type { GardenPestDto, PestLookupItemDto } from '@hedgerow/shared-types';

/** A shared catalog pest as the lookup reads it. */
export interface CatalogPestEntry {
  id: string;
  name: string;
  aliases: string[];
  crops: string[];
}

/**
 * The pests a sighting can name, in the order the lookup offers them: those
 * attacking a crop growing in the bed first, then the rest, each group A to Z
 * by name. The shared catalog's pests and the property's own are mixed.
 *
 * @param bedCrops - Crop ids growing in the bed; empty puts every pest in one group.
 * @see ADR 0051
 */
export function pestLookup(
  catalog: CatalogPestEntry[],
  own: GardenPestDto[],
  bedCrops: string[],
): PestLookupItemDto[] {
  const growing = new Set(bedCrops);
  const attacks = (crops: string[]) => crops.some((crop) => growing.has(crop));
  const items: PestLookupItemDto[] = [
    ...catalog.map((pest) => ({
      id: pest.id,
      source: 'catalog' as const,
      name: pest.name,
      aliases: pest.aliases,
      crops: pest.crops,
      attacksBed: attacks(pest.crops),
    })),
    ...own.map((pest) => ({
      id: pest.id,
      source: 'property' as const,
      name: pest.name,
      aliases: [],
      crops: pest.crops,
      attacksBed: attacks(pest.crops),
    })),
  ];
  return items.sort(
    (a, b) => Number(b.attacksBed) - Number(a.attacksBed) || a.name.localeCompare(b.name),
  );
}

/**
 * Why a name can't be used for one of the property's own pests: it repeats a
 * shared catalog pest's name or alias, or another of the property's pests.
 * Case is ignored.
 *
 * @param exceptId - The pest being renamed, which may keep its own name.
 * @returns A message safe to show a household; `null` when the name can be used.
 */
export function pestNameProblem(
  name: string,
  catalog: CatalogPestEntry[],
  own: GardenPestDto[],
  exceptId?: string,
): string | null {
  const wanted = name.trim().toLocaleLowerCase();
  const inCatalog = catalog.find((pest) =>
    [pest.name, ...pest.aliases].some((known) => known.toLocaleLowerCase() === wanted),
  );
  if (inCatalog) {
    return `${inCatalog.name} is already in the catalog: choose it from the list`;
  }
  const taken = own.find(
    (pest) => pest.id !== exceptId && pest.name.toLocaleLowerCase() === wanted,
  );
  return taken ? `This property already has a pest named ${taken.name}` : null;
}

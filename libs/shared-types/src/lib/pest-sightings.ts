/**
 * How bad a pest sighting was: words a gardener picks at a glance.
 *
 * @see ADR 0051
 */
export type PestSeverity = 'few' | 'spreading' | 'damaging';

export const PEST_SEVERITIES: readonly PestSeverity[] = ['few', 'spreading', 'damaging'];

/** Where a sighting's pest comes from: the shared catalog, or the property's own pests. */
export type PestSource = 'catalog' | 'property';

/** A pest the sighting lookup offers. */
export interface PestLookupItemDto {
  /** A catalog pest id (`flea-beetles`) or a property pest's uuid, by `source`. */
  id: string;
  source: PestSource;
  name: string;
  /** Other names to search by; always empty for a property's own pest. */
  aliases: string[];
  /** Crop ids the pest attacks. */
  crops: string[];
  /** Whether it attacks a crop growing in the bed asked about; the lookup lists these first. */
  attacksBed: boolean;
}

/**
 * One of a property's own pests, for anything the shared catalog lacks.
 *
 * @see ADR 0051
 */
export interface GardenPestDto {
  id: string;
  name: string;
  crops: string[];
  /** How many sightings name it; one with any cannot be deleted. */
  sightings: number;
}

/**
 * A pest seen on a bed on a day.
 *
 * @see ADR 0051
 */
export interface PestSightingDto {
  id: string;
  bedId: string;
  bedName: string;
  plantingId: string | null;
  pest: {
    source: PestSource;
    id: string;
    /** The pest's name, or the catalog id when a later catalog dropped the pest. */
    name: string;
  };
  seenOn: string;
  severity: PestSeverity;
  note: string | null;
  /** The display name or email of who recorded it; null once that account is deleted. */
  recordedBy: string | null;
}

/**
 * Recording a sighting: the pest is exactly one catalog or property pest.
 *
 * @see ADR 0051
 */
export interface PestSightingCreateDto {
  bedId: string;
  plantingId?: string | null;
  pest: { source: PestSource; id: string };
  seenOn: string;
  severity: PestSeverity;
  note?: string | null;
}

/** Changing a sighting's day, how bad it was, or its note. */
export type PestSightingPatchDto = Partial<
  Pick<PestSightingCreateDto, 'seenOn' | 'severity' | 'note'>
>;

/** Adding or changing one of a property's own pests. */
export interface GardenPestInputDto {
  name: string;
  /** Crop ids it attacks; at least one. */
  crops: string[];
}

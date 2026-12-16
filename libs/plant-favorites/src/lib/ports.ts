// What favorites read and write, in their own words (ADR 0057). The API
// passes repositories that fit; this library never names one.
import type { NamedRootstockDto } from '@hedgerow/shared-types';

/** A favorite's plant: the fields a favorites list shows. */
export interface FavoritePlant {
  id: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  family: string | null;
  zoneMin: number;
  zoneMax: number;
  spacingInches: number | null;
  dwarfSpacingInches: number | null;
  semiDwarfSpacingInches: number | null;
  standardSpacingInches: number | null;
  namedRootstocks: NamedRootstockDto[] | null;
  /** active, or deprecated once the catalog retires it. */
  status: string;
}

/** A member's favorites. */
export interface FavoriteStore {
  /** One page, by plant name. */
  listForUser(
    userId: string,
    page: number,
    pageSize: number,
  ): Promise<{
    items: Array<{ favoriteId: string; createdAt: Date; plant: FavoritePlant }>;
    page: number;
    pageSize: number;
    totalCount: number;
  }>;
  /**
   * Adds a favorite, or returns the one already there.
   *
   * @returns The favorite; `undefined` only if the write returned nothing.
   */
  add(
    userId: string,
    plantId: string,
    clientMutationId?: string,
  ): Promise<{ id: string; plantId: string; createdAt: Date } | undefined>;
  remove(userId: string, plantId: string): Promise<void>;
}

/** Finds a catalog plant, to refuse a favorite of one that does not exist. */
export interface PlantFinder {
  getById(id: string): Promise<{ id: string } | null>;
}

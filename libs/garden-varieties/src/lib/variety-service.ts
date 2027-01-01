import type { MembershipReader } from '@hedgerow/auth';
import {
  domainError,
  gardenAccess,
  normalizeVarietyName,
  type GardenRole,
  type GardenVarietiesDto,
  type GardenVarietyDto,
} from '@hedgerow/shared-types';

/** Errors this service throws, each safe to show a household. */
export const VARIETY_ERRORS = {
  viewer: () => domainError('FORBIDDEN', 'Viewers cannot change varieties'),
  plantNotFound: () => domainError('NOT_FOUND', 'Plant not found'),
  varietyNotFound: () => domainError('NOT_FOUND', 'Variety not found'),
  nameTaken: () =>
    domainError('CONFLICT', 'This property already has a variety of that plant by that name'),
  inUse: () =>
    domainError(
      'CONFLICT',
      'Plantings or seed packets use this variety. Change them to another first, then delete it',
    ),
} as const;

/** A stored variety, with its catalog plant's name. */
export interface VarietyRow {
  id: string;
  plantId: string;
  commonName: string;
  cultivar: string | null;
  name: string;
  note: string | null;
  daysToMaturity: number | null;
}

/** What a variety's name, note, and days to maturity are set to. */
export interface VarietyFields {
  name: string;
  nameNormalized: string;
  note: string | null;
  daysToMaturity: number | null;
}

/**
 * Finds one of a property's varieties, for a planting or seed packet to name.
 *
 * @returns `null` when the property has no such variety.
 */
export type FindVariety = (
  gardenId: string,
  id: string,
) => Promise<{ id: string; plantId: string } | null>;

/** Where a property's varieties are kept; the repository implements it. */
export interface VarietyStore {
  /** The property's varieties, A to Z by plant, then by name. */
  list(gardenId: string): Promise<VarietyRow[]>;
  /** @returns `null` when the property has no such variety. */
  get(gardenId: string, id: string): Promise<VarietyRow | null>;
  /** @returns `null` when the property already has a variety of the plant by that name. */
  insert(input: VarietyFields & { gardenId: string; plantId: string }): Promise<string | null>;
  /** @returns `false` when the new name is another variety's of the same plant. */
  update(gardenId: string, id: string, patch: Partial<VarietyFields>): Promise<boolean>;
  /** @returns `false` when a planting or seed packet still uses it. */
  delete(gardenId: string, id: string): Promise<boolean>;
  /** Whether the catalog has the plant. */
  plantExists(plantId: string): Promise<boolean>;
}

/**
 * A property's own varieties of catalog plants, such as a family heirloom.
 * Members read; owners and collaborators write. A variety in use by a planting
 * or seed packet cannot be deleted, so no planting loses its name.
 *
 * @see ADR 0068
 */
export class VarietyService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly store: VarietyStore,
  ) {}

  /** @throws `NOT_FOUND` for a non-member. */
  async list(gardenId: string, userId: string): Promise<GardenVarietiesDto> {
    const membership = gardenAccess(
      await this.memberships.get(gardenId, userId),
      'view',
      VARIETY_ERRORS.viewer,
    );
    return {
      myRole: membership.role as GardenRole,
      varieties: (await this.store.list(gardenId)).map(toVariety),
    };
  }

  /**
   * Adds a variety of a catalog plant.
   *
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member or a plant
   *   the catalog lacks; `CONFLICT` for a name the plant already has here.
   */
  async add(
    gardenId: string,
    userId: string,
    input: { plantId: string; name: string; note?: string | null; daysToMaturity?: number | null },
  ): Promise<GardenVarietyDto> {
    await this.requireEditor(gardenId, userId);
    if (!(await this.store.plantExists(input.plantId))) throw VARIETY_ERRORS.plantNotFound();
    const id = await this.store.insert({
      gardenId,
      plantId: input.plantId,
      name: input.name.trim(),
      nameNormalized: normalizeVarietyName(input.name),
      note: input.note?.trim() || null,
      daysToMaturity: input.daysToMaturity ?? null,
    });
    if (!id) throw VARIETY_ERRORS.nameTaken();
    return this.variety(gardenId, id);
  }

  /**
   * Changes a variety's name, note, or days to maturity.
   *
   * @param patch - Only the fields given change; `null`, or a blank note, clears one.
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member or an unknown
   *   variety; `CONFLICT` for a name the plant already has here.
   */
  async change(
    gardenId: string,
    userId: string,
    id: string,
    patch: { name?: string; note?: string | null; daysToMaturity?: number | null },
  ): Promise<GardenVarietyDto> {
    await this.requireEditor(gardenId, userId);
    if (!(await this.store.get(gardenId, id))) throw VARIETY_ERRORS.varietyNotFound();
    const changed = await this.store.update(gardenId, id, {
      ...(patch.name !== undefined
        ? { name: patch.name.trim(), nameNormalized: normalizeVarietyName(patch.name) }
        : {}),
      ...(patch.note !== undefined ? { note: patch.note?.trim() || null } : {}),
      ...(patch.daysToMaturity !== undefined ? { daysToMaturity: patch.daysToMaturity } : {}),
    });
    if (!changed) throw VARIETY_ERRORS.nameTaken();
    return this.variety(gardenId, id);
  }

  /**
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member or an unknown
   *   variety; `CONFLICT` while a planting or seed packet uses it.
   */
  async remove(gardenId: string, userId: string, id: string): Promise<void> {
    await this.requireEditor(gardenId, userId);
    if (!(await this.store.get(gardenId, id))) throw VARIETY_ERRORS.varietyNotFound();
    if (!(await this.store.delete(gardenId, id))) throw VARIETY_ERRORS.inUse();
  }

  private async variety(gardenId: string, id: string): Promise<GardenVarietyDto> {
    const row = await this.store.get(gardenId, id);
    // Gone only if another member deleted it between the write and this read.
    if (!row) throw VARIETY_ERRORS.varietyNotFound();
    return toVariety(row);
  }

  private async requireEditor(gardenId: string, userId: string) {
    gardenAccess(await this.memberships.get(gardenId, userId), 'edit', VARIETY_ERRORS.viewer);
  }
}

/**
 * The variety a planting or seed packet is to have, checked to be the
 * property's and of the same plant.
 *
 * @param varietyId - `undefined` leaves it as it is and gives `undefined`;
 *   `null` gives `null`, the plant as the catalog has it.
 * @throws `NOT_FOUND` for a variety the property lacks; `VALIDATION_ERROR` for
 *   one of another plant.
 */
export async function checkedVariety(
  find: FindVariety,
  target: { gardenId: string; plantId: string },
  varietyId: string | null | undefined,
): Promise<string | null | undefined> {
  if (!varietyId) return varietyId;
  const variety = await find(target.gardenId, varietyId);
  if (!variety) throw VARIETY_ERRORS.varietyNotFound();
  if (variety.plantId !== target.plantId) {
    throw domainError('VALIDATION_ERROR', 'That variety is of another plant');
  }
  return variety.id;
}

function toVariety(row: VarietyRow): GardenVarietyDto {
  return {
    id: row.id,
    plantId: row.plantId,
    commonName: row.commonName,
    cultivar: row.cultivar,
    name: row.name,
    note: row.note,
    daysToMaturity: row.daysToMaturity,
  };
}

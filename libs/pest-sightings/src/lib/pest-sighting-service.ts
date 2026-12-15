import { domainError, gardenAccess } from '@hedgerow/shared-types';
import { pestGuidance, type MemberPlace } from '@hedgerow/plant-catalog';
import type {
  CatalogPestDto,
  GardenPestDto,
  PestLookupItemDto,
  PestSeverity,
  PestSightingDto,
  PestSource,
  PlantPestDto,
} from '@hedgerow/shared-types';
import { pestLookup, pestNameProblem, type CatalogPestEntry } from './lookup';

/** Errors this service throws, each safe to show a household. */
export const PEST_SIGHTING_ERRORS = {
  viewer: () => domainError('FORBIDDEN', 'Viewers cannot record pests'),
  bedNotFound: () => domainError('NOT_FOUND', 'Bed not found'),
  plantingNotFound: () => domainError('NOT_FOUND', 'Planting not found'),
  plantingNotInBed: () => domainError('VALIDATION_ERROR', 'That planting is not in this bed'),
  pestNotFound: () => domainError('NOT_FOUND', 'Pest not found'),
  sightingNotFound: () => domainError('NOT_FOUND', 'Sighting not found'),
  future: () => domainError('VALIDATION_ERROR', 'The day seen cannot be in the future'),
  unknownCrop: (id: string) => domainError('VALIDATION_ERROR', `Unknown crop: ${id}`),
  nameTaken: (message: string) => domainError('CONFLICT', message),
  pestInUse: (sightings: number) =>
    domainError(
      'CONFLICT',
      `This pest has ${sightings} ${sightings === 1 ? 'sighting' : 'sightings'}; delete them first`,
    ),
} as const;

/** Reads a member's role at a property (principle V). */
export interface PestMembershipReader {
  getMembership(gardenId: string, userId: string): Promise<{ role: string } | null>;
}

/** Where sightings and a property's own pests are kept; the repository implements it. */
export interface PestSightingStore {
  catalogPests(): Promise<CatalogPestEntry[]>;
  /**
   * One catalog pest with its controls and regional guidance.
   *
   * @returns `null` when the catalog lacks it.
   */
  catalogPest(id: string): Promise<CatalogPestDto | null>;
  /** The property's country and hardiness zone, to choose guidance by. */
  gardenPlace(gardenId: string): Promise<MemberPlace>;
  knownCrops(cropIds: string[]): Promise<string[]>;
  bedCrops(gardenId: string, bedId: string): Promise<string[]>;
  listGardenPests(gardenId: string): Promise<GardenPestDto[]>;
  getGardenPest(gardenId: string, id: string): Promise<GardenPestDto | null>;
  insertGardenPest(input: {
    gardenId: string;
    name: string;
    crops: string[];
    createdBy: string;
  }): Promise<string>;
  updateGardenPest(
    gardenId: string,
    id: string,
    patch: { name: string; crops: string[] },
  ): Promise<void>;
  deleteGardenPest(gardenId: string, id: string): Promise<void>;
  listSightings(gardenId: string, bedId?: string): Promise<PestSightingDto[]>;
  getSighting(gardenId: string, id: string): Promise<PestSightingDto | null>;
  insertSighting(input: {
    gardenId: string;
    bedId: string;
    plantingId: string | null;
    catalogPestId: string | null;
    gardenPestId: string | null;
    seenOn: string;
    severity: PestSeverity;
    note: string | null;
    recordedBy: string;
  }): Promise<string>;
  updateSighting(
    gardenId: string,
    id: string,
    patch: { seenOn?: string; severity?: PestSeverity; note?: string | null },
  ): Promise<void>;
  deleteSighting(gardenId: string, id: string): Promise<void>;
}

/** Beds and plantings of a property, to check what a sighting points at. */
export interface PestSightingPlaces {
  bedInGarden(gardenId: string, bedId: string): Promise<boolean>;
  /**
   * The bed a planting of this property is in.
   *
   * @returns The bed's id; `null` when the planting is not in a bed;
   *   `undefined` when the property has no such planting.
   */
  plantingBed(gardenId: string, plantingId: string): Promise<string | null | undefined>;
}

/**
 * Names a pest marked "not a problem here" again.
 *
 * @see ADR 0047
 */
export interface IgnoredPestRestorer {
  restore(gardenId: string, pestId: string): Promise<void>;
}

/** A sighting as a member records it; the pest is a catalog id or a property pest's uuid. */
export interface PestSightingInput {
  bedId: string;
  plantingId?: string | null;
  pest: { source: PestSource; id: string };
  seenOn: string;
  severity: PestSeverity;
  note?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The day after `today` (YYYY-MM-DD): a member a time zone ahead may already be there. */
function dayAfter(today: string): string {
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** A row read back after this request wrote it: gone only if someone deleted it in between. */
function readBack<T>(row: T | null | undefined, gone: () => Error): T {
  if (row == null) throw gone();
  return row;
}

/**
 * Pest sightings and a property's own pests. Members read; owners and
 * collaborators write. Where a method takes `today`, it is the server's date
 * (`YYYY-MM-DD`); a sighting may be dated up to a day after it, for members in
 * a time zone ahead. Errors are {@link PEST_SIGHTING_ERRORS}.
 *
 * @see ADR 0051
 */
export class PestSightingService {
  constructor(
    private readonly memberships: PestMembershipReader,
    private readonly store: PestSightingStore,
    private readonly places: PestSightingPlaces,
    private readonly ignored: IgnoredPestRestorer,
  ) {}

  /** The pests a sighting can name; with `bedId`, those of the bed's crops first. */
  async lookup(gardenId: string, userId: string, bedId?: string): Promise<PestLookupItemDto[]> {
    await this.access(gardenId, userId, 'view');
    const [catalog, own, crops] = await Promise.all([
      this.store.catalogPests(),
      this.store.listGardenPests(gardenId),
      bedId ? this.store.bedCrops(gardenId, bedId) : Promise.resolve([]),
    ]);
    return pestLookup(catalog, own, crops);
  }

  /**
   * What to do about a catalog pest: its controls, with the regional guidance
   * for the property's country and zone. Shown after a sighting.
   *
   * @throws `NOT_FOUND` for a non-member, or when the catalog has no such pest.
   * @see ADR 0045
   */
  async guidance(gardenId: string, userId: string, pestId: string): Promise<PlantPestDto> {
    await this.access(gardenId, userId, 'view');
    const [pest, place] = await Promise.all([
      this.store.catalogPest(pestId),
      this.store.gardenPlace(gardenId),
    ]);
    if (!pest) throw PEST_SIGHTING_ERRORS.pestNotFound();
    return pestGuidance(pest, [place]);
  }

  /** The property's sightings, newest first; with `bedId`, that bed's only. */
  async listSightings(
    gardenId: string,
    userId: string,
    bedId?: string,
  ): Promise<PestSightingDto[]> {
    await this.access(gardenId, userId, 'view');
    return this.store.listSightings(gardenId, bedId);
  }

  /** The property's own pests, each with how many sightings name it. */
  async listGardenPests(gardenId: string, userId: string): Promise<GardenPestDto[]> {
    await this.access(gardenId, userId, 'view');
    return this.store.listGardenPests(gardenId);
  }

  /**
   * Records a sighting. A catalog pest marked "not a problem here" is named
   * again: the household has just seen it at the property.
   *
   * @param today - The server's date, `YYYY-MM-DD`.
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member, or an
   *   unknown bed, planting, or pest; `VALIDATION_ERROR` for a planting in another bed or a day more
   *   than one after `today`.
   */
  async record(
    gardenId: string,
    userId: string,
    input: PestSightingInput,
    today: string,
  ): Promise<PestSightingDto> {
    await this.access(gardenId, userId, 'edit');
    if (!(await this.places.bedInGarden(gardenId, input.bedId))) {
      throw PEST_SIGHTING_ERRORS.bedNotFound();
    }
    const plantingId = input.plantingId ?? null;
    if (plantingId) await this.checkPlanting(gardenId, plantingId, input.bedId);
    if (input.seenOn > dayAfter(today)) throw PEST_SIGHTING_ERRORS.future();
    const pest = await this.resolvePest(gardenId, input.pest);

    const id = await this.store.insertSighting({
      gardenId,
      bedId: input.bedId,
      plantingId,
      ...pest,
      seenOn: input.seenOn,
      severity: input.severity,
      note: input.note || null,
      recordedBy: userId,
    });
    if (pest.catalogPestId) await this.ignored.restore(gardenId, pest.catalogPestId);
    return readBack(
      await this.store.getSighting(gardenId, id),
      PEST_SIGHTING_ERRORS.sightingNotFound,
    );
  }

  /**
   * Changes a sighting's day, how bad it was, or its note.
   *
   * @param patch - Only the fields given change; an empty `note` clears it.
   * @param today - The server's date, `YYYY-MM-DD`.
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member or an
   *   unknown sighting;
   *   `VALIDATION_ERROR` for a day more than one after `today`.
   */
  async changeSighting(
    gardenId: string,
    userId: string,
    id: string,
    patch: { seenOn?: string; severity?: PestSeverity; note?: string | null },
    today: string,
  ): Promise<PestSightingDto> {
    await this.access(gardenId, userId, 'edit');
    if (!(await this.store.getSighting(gardenId, id)))
      throw PEST_SIGHTING_ERRORS.sightingNotFound();
    if (patch.seenOn && patch.seenOn > dayAfter(today)) throw PEST_SIGHTING_ERRORS.future();
    await this.store.updateSighting(gardenId, id, {
      ...patch,
      ...(patch.note !== undefined ? { note: patch.note || null } : {}),
    });
    return readBack(
      await this.store.getSighting(gardenId, id),
      PEST_SIGHTING_ERRORS.sightingNotFound,
    );
  }

  async deleteSighting(gardenId: string, userId: string, id: string): Promise<void> {
    await this.access(gardenId, userId, 'edit');
    if (!(await this.store.getSighting(gardenId, id)))
      throw PEST_SIGHTING_ERRORS.sightingNotFound();
    await this.store.deleteSighting(gardenId, id);
  }

  /** Adds one of the property's own pests, for something the shared catalog lacks. */
  async addPest(
    gardenId: string,
    userId: string,
    input: { name: string; crops: string[] },
  ): Promise<GardenPestDto> {
    await this.access(gardenId, userId, 'edit');
    const crops = await this.checkPest(gardenId, input);
    const id = await this.store.insertGardenPest({
      gardenId,
      name: input.name.trim(),
      crops,
      createdBy: userId,
    });
    return readBack(
      await this.store.getGardenPest(gardenId, id),
      PEST_SIGHTING_ERRORS.pestNotFound,
    );
  }

  /** Renames one of the property's own pests, or changes the crops it attacks. */
  async changePest(
    gardenId: string,
    userId: string,
    id: string,
    input: { name: string; crops: string[] },
  ): Promise<GardenPestDto> {
    await this.access(gardenId, userId, 'edit');
    if (!UUID.test(id) || !(await this.store.getGardenPest(gardenId, id))) {
      throw PEST_SIGHTING_ERRORS.pestNotFound();
    }
    const crops = await this.checkPest(gardenId, input, id);
    await this.store.updateGardenPest(gardenId, id, { name: input.name.trim(), crops });
    return readBack(
      await this.store.getGardenPest(gardenId, id),
      PEST_SIGHTING_ERRORS.pestNotFound,
    );
  }

  /** Deletes one of the property's own pests; refused while sightings name it. */
  async deletePest(gardenId: string, userId: string, id: string): Promise<void> {
    await this.access(gardenId, userId, 'edit');
    const pest = UUID.test(id) ? await this.store.getGardenPest(gardenId, id) : null;
    if (!pest) throw PEST_SIGHTING_ERRORS.pestNotFound();
    if (pest.sightings > 0) throw PEST_SIGHTING_ERRORS.pestInUse(pest.sightings);
    await this.store.deleteGardenPest(gardenId, id);
  }

  private async access(gardenId: string, userId: string, access: 'view' | 'edit') {
    gardenAccess(
      await this.memberships.getMembership(gardenId, userId),
      access,
      PEST_SIGHTING_ERRORS.viewer,
    );
  }

  private async checkPlanting(gardenId: string, plantingId: string, bedId: string) {
    const plantingBed = await this.places.plantingBed(gardenId, plantingId);
    if (plantingBed === undefined) throw PEST_SIGHTING_ERRORS.plantingNotFound();
    if (plantingBed !== bedId) throw PEST_SIGHTING_ERRORS.plantingNotInBed();
  }

  /** The stored pest ids for a sighting's pest, once it is known to exist here. */
  private async resolvePest(gardenId: string, pest: { source: PestSource; id: string }) {
    if (pest.source === 'property') {
      if (!UUID.test(pest.id) || !(await this.store.getGardenPest(gardenId, pest.id))) {
        throw PEST_SIGHTING_ERRORS.pestNotFound();
      }
      return { catalogPestId: null, gardenPestId: pest.id };
    }
    const catalog = await this.store.catalogPests();
    if (!catalog.some((entry) => entry.id === pest.id)) throw PEST_SIGHTING_ERRORS.pestNotFound();
    return { catalogPestId: pest.id, gardenPestId: null };
  }

  /** Checks a property pest's name and crops; returns the crops without repeats. */
  private async checkPest(
    gardenId: string,
    input: { name: string; crops: string[] },
    exceptId?: string,
  ): Promise<string[]> {
    const crops = [...new Set(input.crops)];
    const known = new Set(await this.store.knownCrops(crops));
    const unknown = crops.find((crop) => !known.has(crop));
    if (unknown) throw PEST_SIGHTING_ERRORS.unknownCrop(unknown);
    const [catalog, own] = await Promise.all([
      this.store.catalogPests(),
      this.store.listGardenPests(gardenId),
    ]);
    const problem = pestNameProblem(input.name, catalog, own, exceptId);
    if (problem) throw PEST_SIGHTING_ERRORS.nameTaken(problem);
    return crops;
  }
}

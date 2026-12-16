import { PestSightingService, PEST_SIGHTING_ERRORS } from '@hedgerow/pest-sightings';
import {
  BedRepository,
  CareEventRepository,
  CatalogPestRepository,
  GardenMembershipRepository,
  GardenRepository,
  PestSightingRepository,
  PlantingRepository,
} from '@hedgerow/plant-catalog-data';
import { isUniqueViolation, type AppDatabase } from '@hedgerow/database';

/**
 * Runs a write that sets a property pest's name. Two members adding the same
 * name at once pass the service's check; the unique index decides, and the
 * loser gets the same 409 as the check gives.
 */
export async function withUniquePestName<T>(work: () => Promise<T>, name: string): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw PEST_SIGHTING_ERRORS.nameTaken(`This property already has a pest named ${name}`);
    }
    throw err;
  }
}

/** Pest sightings and a property's own pests over the database (ADR 0051). */
export function openPestSightingService(db: AppDatabase): PestSightingService {
  const memberships = new GardenMembershipRepository(db);
  const repo = new PestSightingRepository(db);
  const beds = new BedRepository(db);
  const plantings = new PlantingRepository(db);
  const events = new CareEventRepository(db);
  const catalog = new CatalogPestRepository(db);
  const gardens = new GardenRepository(db);
  return new PestSightingService(
    {
      getMembership: async (gardenId, userId) => {
        const row = await memberships.get(gardenId, userId);
        return row ? { role: row.role } : null;
      },
    },
    {
      catalogPests: () => repo.catalogPests(),
      catalogPest: (id) => catalog.get(id),
      gardenPlace: async (gardenId) => {
        const garden = await gardens.getById(gardenId);
        return { country: garden?.countryCode ?? null, zone: garden?.hardinessZone ?? null };
      },
      knownCrops: (ids) => repo.knownCrops(ids),
      bedCrops: (gardenId, bedId) => repo.bedCrops(gardenId, bedId),
      listGardenPests: (gardenId) => repo.listGardenPests(gardenId),
      getGardenPest: (gardenId, id) => repo.getGardenPest(gardenId, id),
      insertGardenPest: (input) =>
        withUniquePestName(() => repo.insertGardenPest(input), input.name),
      updateGardenPest: (gardenId, id, patch) =>
        withUniquePestName(() => repo.updateGardenPest(gardenId, id, patch), patch.name),
      deleteGardenPest: (gardenId, id) => repo.deleteGardenPest(gardenId, id),
      listSightings: (gardenId, bedId) => repo.listSightings(gardenId, bedId),
      getSighting: (gardenId, id) => repo.getSighting(gardenId, id),
      insertSighting: (input) => repo.insertSighting(input),
      updateSighting: (gardenId, id, patch) => repo.updateSighting(gardenId, id, patch),
      deleteSighting: (gardenId, id) => repo.deleteSighting(gardenId, id),
    },
    {
      bedInGarden: async (gardenId, bedId) => (await beds.getInGarden(gardenId, bedId)) !== null,
      plantingBed: async (gardenId, plantingId) => {
        const planting = await plantings.getInGarden(gardenId, plantingId);
        return planting ? planting.bedId : undefined;
      },
    },
    { restore: (gardenId, pestId) => events.restorePest(gardenId, pestId) },
  );
}

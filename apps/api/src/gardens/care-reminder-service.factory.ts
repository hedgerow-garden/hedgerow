import { CareReminderService } from '@hedgerow/care-reminders';
import { waterOutlookFor, type WaterOutlook } from '@hedgerow/garden-place';
import {
  BedRepository,
  CareEventRepository,
  CatalogPestRepository,
  GardenMembershipRepository,
  GardenRepository,
  PlantingRepository,
} from '@hedgerow/plant-catalog-data';
import { type AppDatabase } from '@hedgerow/database';

/** One outlook for the process, so the reminders page, Today, and the daily send share its cache. */
let water: WaterOutlook | undefined;

/** Care reminders over the database, watering by each property's weather (ADR 0035). */
export function openCareReminderService(db: AppDatabase): CareReminderService {
  const memberships = new GardenMembershipRepository(db);
  const events = new CareEventRepository(db);
  const gardens = new GardenRepository(db);
  const beds = new BedRepository(db);
  const pests = new CatalogPestRepository(db);
  water ??= waterOutlookFor();
  const outlook = water;
  return new CareReminderService(
    {
      getMembership: async (gardenId, userId) => {
        const row = await memberships.get(gardenId, userId);
        return row ? { role: row.role } : null;
      },
    },
    new PlantingRepository(db),
    {
      listForGarden: (gardenId) => events.listForGarden(gardenId),
      upsert: (plantingId, kind, occurrenceOn, action) =>
        events.upsertEvent(plantingId, kind, occurrenceOn, action),
      remove: (plantingId, kind, occurrenceOn) =>
        events.deleteEvent(plantingId, kind, occurrenceOn),
    },
    async (gardenId, asOf) => {
      const garden = await gardens.getById(gardenId);
      if (garden?.latitude == null || garden.longitude == null) return null;
      return outlook.daily(garden.latitude, garden.longitude, asOf);
    },
    {
      pests: (cropIds) => pests.listForCrops(cropIds),
      country: async (gardenId) => (await gardens.getById(gardenId))?.countryCode ?? null,
      bedInGarden: async (gardenId, bedId) => (await beds.getInGarden(gardenId, bedId)) !== null,
      listForGarden: (gardenId) => events.listScoutsForGarden(gardenId),
      upsert: (bedId, occurrenceOn, action) => events.upsertScout(bedId, occurrenceOn, action),
      remove: (bedId, occurrenceOn) => events.deleteScout(bedId, occurrenceOn),
      ignored: (gardenId) => events.listIgnoredPests(gardenId),
      ignore: (gardenId, pestId) => events.ignorePest(gardenId, pestId),
      restore: (gardenId, pestId) => events.restorePest(gardenId, pestId),
      names: (pestIds) => pests.namesFor(pestIds),
    },
  );
}

import { coverKey, weatherAlerts } from '@hedgerow/care-reminders';
import { FrostCoverRepository } from '@hedgerow/care-data';
import { climateLookupFor, temperatureOutlookFor } from '@hedgerow/garden-place';
import { GardenRepository } from '@hedgerow/gardens-data';
import { PlantingRepository } from '@hedgerow/plantings-data';
import { type AppDatabase } from '@hedgerow/database';
import type { TodaySources } from '@hedgerow/reminder-delivery';
import { plantName, type FrostTolerance } from '@hedgerow/shared-types';
import { openCalendarService } from './calendar-service.factory';
import { openGardenService } from './garden-service.factory';
import { openCareReminderService } from './care-reminder-service.factory';

/** Today's sources over the database: shared by the Today page and the daily reminders. */
export function todaySources(db: AppDatabase): TodaySources {
  const climate = climateLookupFor();
  const forecast = temperatureOutlookFor();
  const gardenRows = new GardenRepository(db);
  const plantings = new PlantingRepository(db);
  const covers = new FrostCoverRepository(db);
  const gardens = openGardenService(db, climate);
  const calendar = openCalendarService(db);
  const reminders = openCareReminderService(db);
  return {
    gardens: async (userId) => (await gardens.list(userId, 1, 100)).items,
    reminders: async (gardenId, userId, asOf) =>
      (await reminders.list(gardenId, userId, asOf)).items,
    calendar: async (gardenId, userId) =>
      (await calendar.list(userId, gardenId, { pageSize: 200 })).entries,
    // Only called for properties `gardens` listed for the member.
    weather: async (gardenId, asOf) => {
      const garden = await gardenRows.getById(gardenId);
      if (garden?.latitude == null || garden.longitude == null) return [];
      // Plants in beds still growing; trays and waiting transplants are under
      // cover, and planned ones are not in the ground yet (ADR 0040).
      const inBeds = (await plantings.listAllForReminders(gardenId)).filter(
        (p) => p.bedId != null && p.plantedOn != null && p.harvestedOn == null,
      );
      if (inBeds.length === 0) return [];
      return weatherAlerts(
        inBeds.map((p) => ({
          name: plantName(p),
          bedName: p.bedName,
          bedId: p.bedId,
          frostTolerance: isFrostTolerance(p.frostTolerance) ? p.frostTolerance : null,
          growMaxC: p.growMaxC,
        })),
        await forecast.daily(garden.latitude, garden.longitude, asOf),
        asOf,
        // Beds a member covered for a frost night (ADR 0032).
        new Set(
          (await covers.listForGarden(gardenId, asOf)).map((c) => coverKey(c.bedId, c.coveredOn)),
        ),
      );
    },
  };
}

function isFrostTolerance(value: string | null): value is FrostTolerance {
  return value === 'tender' || value === 'half-hardy' || value === 'hardy';
}

import { SeedPacketService } from '@hedgerow/seed-packets';
import { PlantRepository } from '@hedgerow/plant-catalog-data';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { SeedPacketRepository, VarietyRepository } from '@hedgerow/plantings-data';
import { type AppDatabase } from '@hedgerow/database';
import { localDateOf } from '@hedgerow/shared-types';
import { openCalendarService } from './calendar-service.factory';

/** A property's seed packets over the database, with the calendar's "sow this week" (#307). */
export function openSeedPacketService(db: AppDatabase): SeedPacketService {
  const calendar = openCalendarService(db);
  const plants = new PlantRepository(db);
  const varieties = new VarietyRepository(db);
  return new SeedPacketService(
    new GardenMembershipRepository(db),
    new SeedPacketRepository(db),
    async (gardenId, userId, asOf, plantIds) => {
      const sowable = await calendar.sowableNow(userId, gardenId, localDateOf(asOf), {
        fromSeed: true,
      });
      const rows = await plants.getByIds(plantIds);
      return new Set(rows.flatMap((row) => (sowable(row) ? [row.id] : [])));
    },
    (gardenId, id) => varieties.get(gardenId, id),
  );
}

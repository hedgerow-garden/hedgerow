import { CalendarService } from '@hedgerow/planting-calendar';
import { PlantRepository } from '@hedgerow/plant-catalog-data';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/gardens-data';
import {
  CalendarEntryRepository,
  PlantingAreaRepository,
  YearRecordRepository,
} from '@hedgerow/plantings-data';
import { type AppDatabase } from '@hedgerow/database';

/**
 * The one way the API builds a calendar, so the Calendar page, Today, the
 * plant pages, and succession planting all see the same season and areas.
 */
export function openCalendarService(db: AppDatabase): CalendarService {
  return new CalendarService({
    gardens: new GardenRepository(db),
    memberships: new GardenMembershipRepository(db),
    plants: new PlantRepository(db),
    entries: new CalendarEntryRepository(db),
    areas: new PlantingAreaRepository(db),
    seasons: new YearRecordRepository(db),
  });
}

import { GardenService } from '@hedgerow/gardens';
import { climateLookupFor, type ClimateLookup } from '@hedgerow/garden-place';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/plant-catalog-data';
import { type AppDatabase } from '@hedgerow/database';

/** The one way the API builds the property service: its pages and Today share it. */
export function openGardenService(
  db: AppDatabase,
  climate: ClimateLookup = climateLookupFor(),
): GardenService {
  return new GardenService(new GardenRepository(db), new GardenMembershipRepository(db), climate);
}

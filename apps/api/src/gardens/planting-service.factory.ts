import { openCalendarService } from './calendar-service.factory';
import { PlantRepository } from '@hedgerow/plant-catalog-data';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/gardens-data';
import {
  BedRepository,
  PlantingAreaRepository,
  PlantingRepository,
  SoilTestRepository,
  TrayRepository,
  YearRecordRepository,
} from '@hedgerow/plantings-data';
import { transactionOn, type AppDatabase } from '@hedgerow/database';
import { BedService, PlantingService, SoilTestService } from '@hedgerow/seasonal-plantings';

export function openPlantingService(db: AppDatabase) {
  const memberships = new GardenMembershipRepository(db);
  const plants = new PlantRepository(db);
  const calendar = openCalendarService(db);
  return new PlantingService({
    memberships,
    plants,
    plantings: new PlantingRepository(db),
    beds: new BedRepository(db),
    areas: new PlantingAreaRepository(db),
    trays: new TrayRepository(db),
    sowing: { plan: (...args) => calendar.sowingPlanFor(...args) },
    seasons: new YearRecordRepository(db),
    transaction: transactionOn(db, (tx) => ({ plantings: new PlantingRepository(tx) })),
    gardens: new GardenRepository(db),
  });
}

export function openBedService(db: AppDatabase) {
  return new BedService({
    memberships: new GardenMembershipRepository(db),
    plantings: new PlantingRepository(db),
    beds: new BedRepository(db),
    areas: new PlantingAreaRepository(db),
    trays: new TrayRepository(db),
    transaction: transactionOn(db, (tx) => ({
      plantings: new PlantingRepository(tx),
      beds: new BedRepository(tx),
      areas: new PlantingAreaRepository(tx),
      trays: new TrayRepository(tx),
    })),
  });
}

export function openSoilTestService(db: AppDatabase) {
  return new SoilTestService({
    memberships: new GardenMembershipRepository(db),
    areas: new PlantingAreaRepository(db),
    beds: new BedRepository(db),
    tests: new SoilTestRepository(db),
  });
}

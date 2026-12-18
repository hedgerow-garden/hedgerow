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
import {
  BedService,
  domainError,
  PlantingService,
  SoilTestService,
} from '@hedgerow/seasonal-plantings';
import { soilTestCreateSchema, type SoilTestCreateDto } from '@hedgerow/shared-types';

export function openPlantingService(db: AppDatabase) {
  const memberships = new GardenMembershipRepository(db);
  const plants = new PlantRepository(db);
  const calendar = openCalendarService(db);
  return new PlantingService(
    memberships,
    plants,
    new PlantingRepository(db),
    new BedRepository(db),
    new PlantingAreaRepository(db),
    new TrayRepository(db),
    { plan: (...args) => calendar.sowingPlanFor(...args) },
    new YearRecordRepository(db),
    transactionOn(db, (tx) => ({ plantings: new PlantingRepository(tx) })),
    new GardenRepository(db),
  );
}

export function openBedService(db: AppDatabase) {
  return new BedService(
    new GardenMembershipRepository(db),
    new PlantingRepository(db),
    new BedRepository(db),
    new PlantingAreaRepository(db),
    new TrayRepository(db),
    transactionOn(db, (tx) => ({
      plantings: new PlantingRepository(tx),
      beds: new BedRepository(tx),
      areas: new PlantingAreaRepository(tx),
      trays: new TrayRepository(tx),
    })),
  );
}

export function openSoilTestService(db: AppDatabase) {
  return new SoilTestService(
    new GardenMembershipRepository(db),
    new PlantingAreaRepository(db),
    new BedRepository(db),
    new SoilTestRepository(db),
  );
}

export function parseSoilTest(body: unknown): SoilTestCreateDto {
  const parsed = soilTestCreateSchema.safeParse(body);
  if (!parsed.success) {
    throw domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Check the soil test');
  }
  return parsed.data;
}

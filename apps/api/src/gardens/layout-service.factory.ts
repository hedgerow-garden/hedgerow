import { LayoutService } from '@hedgerow/garden-layout/server';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/gardens-data';
import {
  WalkwayRepository,
  BedRepository,
  PlantingAreaRepository,
  PlantingRepository,
  SoilTestRepository,
  YearRecordRepository,
} from '@hedgerow/plantings-data';
import { transactionOn, type AppDatabase } from '@hedgerow/database';

export function openLayoutService(db: AppDatabase): LayoutService {
  return new LayoutService({
    memberships: new GardenMembershipRepository(db),
    plantings: new PlantingRepository(db),
    beds: new BedRepository(db),
    walkways: new WalkwayRepository(db),
    years: new YearRecordRepository(db),
    soilTests: new SoilTestRepository(db),
    plantingAreas: new PlantingAreaRepository(db),
    transaction: transactionOn(db, (tx) => ({
      beds: new BedRepository(tx),
      plantings: new PlantingRepository(tx),
      walkways: new WalkwayRepository(tx),
    })),
    gardens: new GardenRepository(db),
  });
}

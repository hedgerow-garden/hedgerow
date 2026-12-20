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
  return new LayoutService(
    new GardenMembershipRepository(db),
    new PlantingRepository(db),
    new BedRepository(db),
    new WalkwayRepository(db),
    new YearRecordRepository(db),
    new SoilTestRepository(db),
    new PlantingAreaRepository(db),
    transactionOn(db, (tx) => ({
      beds: new BedRepository(tx),
      plantings: new PlantingRepository(tx),
      walkways: new WalkwayRepository(tx),
    })),
    new GardenRepository(db),
  );
}

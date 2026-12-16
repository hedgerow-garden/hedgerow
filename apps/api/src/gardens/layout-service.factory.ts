import { LayoutService } from '@hedgerow/garden-layout/server';
import {
  AreaRepository,
  BedRepository,
  GardenMembershipRepository,
  GardenRepository,
  PlantingAreaRepository,
  PlantingRepository,
  SoilTestRepository,
  YearRecordRepository,
} from '@hedgerow/plant-catalog-data';
import { transactionOn, type AppDatabase } from '@hedgerow/database';

export function openLayoutService(db: AppDatabase): LayoutService {
  return new LayoutService(
    new GardenMembershipRepository(db),
    new PlantingRepository(db),
    new BedRepository(db),
    new AreaRepository(db),
    new YearRecordRepository(db),
    new SoilTestRepository(db),
    new PlantingAreaRepository(db),
    transactionOn(db, (tx) => ({
      beds: new BedRepository(tx),
      plantings: new PlantingRepository(tx),
      areas: new AreaRepository(tx),
    })),
    new GardenRepository(db),
  );
}

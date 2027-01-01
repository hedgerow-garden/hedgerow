import { Module } from '@nestjs/common';
import { GardensController } from './gardens.controller';
import { PlacesController } from './places.controller';
import { GardenMembersController } from './garden-members.controller';
import { GardenCalendarController } from './garden-calendar.controller';
import { GardenHarvestsController, GardenPlantingsController } from './garden-plantings.controller';
import { GardenBedsController } from './garden-beds.controller';
import { GardenLayoutController } from './garden-layout.controller';
import { GardenTransplantsController } from './garden-transplants.controller';
import { GardenRemindersController } from './garden-reminders.controller';
import { GardenSeasonController } from './garden-season.controller';
import { GardenPestSightingsController } from './garden-pest-sightings.controller';
import { GardenSeedPacketsController } from './garden-seed-packets.controller';
import { GardenVarietiesController } from './garden-varieties.controller';
import { GardenAreasController } from './garden-areas.controller';
import { GardenExportController, GardenRestoreController } from './garden-export.controller';
import { CalendarFeedController, GardenCalendarFeedController } from './calendar-feed.controller';
import { GardenMembershipGuard } from './garden-membership.guard';
import { CountryFill } from './country-fill';
import { GardenFrostCoversController } from './garden-frost-covers.controller';
import { GardenBedAssigneeController } from './garden-bed-assignee.controller';
import { JournalModule } from '../journal/journal.module';

@Module({
  imports: [JournalModule],
  controllers: [
    GardensController,
    PlacesController,
    GardenMembersController,
    GardenCalendarController,
    GardenPlantingsController,
    GardenHarvestsController,
    GardenBedsController,
    GardenLayoutController,
    GardenTransplantsController,
    GardenRemindersController,
    GardenSeasonController,
    GardenAreasController,
    GardenExportController,
    GardenRestoreController,
    GardenCalendarFeedController,
    CalendarFeedController,
    GardenPestSightingsController,
    GardenSeedPacketsController,
    GardenVarietiesController,
    GardenFrostCoversController,
    GardenBedAssigneeController,
  ],
  providers: [GardenMembershipGuard, CountryFill],
})
export class GardensModule {}

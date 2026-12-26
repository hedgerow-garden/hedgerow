import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { SeasonService } from '@hedgerow/seasonal-plantings';
import { PlantRepository } from '@hedgerow/plant-catalog-data';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { YearRecordRepository } from '@hedgerow/plantings-data';
import { type AppDatabase } from '@hedgerow/database';
import {
  companionPairSchema,
  seasonSchema,
  type CompanionPairParsed,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { Returns } from '../common/returns';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';

@Controller('gardens/:id/season')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenSeasonController {
  private readonly seasons: SeasonService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.seasons = new SeasonService(
      new GardenMembershipRepository(bundle.db),
      new YearRecordRepository(bundle.db),
      new PlantRepository(bundle.db),
    );
  }

  @Get()
  @Returns(seasonSchema)
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.seasons.get(user.id, id);
  }

  @Post('close')
  @HttpCode(200)
  @Returns(seasonSchema)
  close(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.seasons.close(user.id, id);
  }

  @Post('companions')
  @HttpCode(200)
  @Returns(seasonSchema)
  addCompanion(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: companionPairSchema }) body: CompanionPairParsed,
  ) {
    return this.seasons.addPair(user.id, id, body);
  }
}

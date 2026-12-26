import { Body, Controller, Delete, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { ApiNoContentResponse } from '@nestjs/swagger';
import { FrostCoverService } from '@hedgerow/care-reminders';
import { FrostCoverRepository } from '@hedgerow/care-data';
import type { AppDatabase } from '@hedgerow/database';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { BedRepository } from '@hedgerow/plantings-data';
import { frostCoverSchema, type FrostCoverDto } from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';

/** Beds covered against a frost night, so that night's frost alert leaves them out (ADR 0032). */
@Controller('gardens/:id/frost-covers')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenFrostCoversController {
  private readonly covers: FrostCoverService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    const beds = new BedRepository(bundle.db);
    const store = new FrostCoverRepository(bundle.db);
    this.covers = new FrostCoverService(new GardenMembershipRepository(bundle.db), {
      bedInGarden: async (gardenId, bedId) => (await beds.getInGarden(gardenId, bedId)) !== null,
      cover: (bedId, day) => store.cover(bedId, day),
      uncover: (bedId, day) => store.uncover(bedId, day),
    });
  }

  @Put()
  @HttpCode(204)
  @ApiNoContentResponse()
  async cover(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: frostCoverSchema }) body: FrostCoverDto,
  ) {
    await this.covers.cover(id, user.id, body.bedId, body.date);
  }

  @Delete()
  @HttpCode(204)
  @ApiNoContentResponse()
  async uncover(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: frostCoverSchema }) body: FrostCoverDto,
  ) {
    await this.covers.uncover(id, user.id, body.bedId, body.date);
  }
}

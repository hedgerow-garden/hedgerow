import { Body, Controller, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { ApiNoContentResponse } from '@nestjs/swagger';
import { BedAssignmentService } from '@hedgerow/care-reminders';
import type { AppDatabase } from '@hedgerow/database';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { BedRepository } from '@hedgerow/plantings-data';
import { bedAssigneeSchema, type BedAssignee } from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { idOf } from '../common/ids';
import { GardenMembershipGuard } from './garden-membership.guard';

/** Who looks after a bed, so its tasks go to them (ADR 0062). */
@Controller('gardens/:id/beds/:bedId/assignee')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenBedAssigneeController {
  private readonly assignments: BedAssignmentService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.assignments = new BedAssignmentService(
      new GardenMembershipRepository(bundle.db),
      new BedRepository(bundle.db),
    );
  }

  @Put()
  @HttpCode(204)
  @ApiNoContentResponse()
  async assign(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Body({ schema: bedAssigneeSchema }) body: BedAssignee,
  ) {
    await this.assignments.assign(id, user.id, bedId, body.userId);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { ApiNoContentResponse } from '@nestjs/swagger';
import { CareReminderService, DoneTaskService } from '@hedgerow/care-reminders';
import { CareEventRepository } from '@hedgerow/care-data';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { PlantingService } from '@hedgerow/seasonal-plantings';
import type { AppDatabase } from '@hedgerow/database';
import {
  asOfQuerySchema,
  doneTaskListSchema,
  pestMutationSchema,
  reminderListSchema,
  reminderMutationSchema,
  type AsOfQuery,
  type PestMutationDto,
  type ReminderMutation,
} from '@hedgerow/shared-types';
import { Returns } from '../common/returns';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openCareReminderService } from './care-reminder-service.factory';
import { openPlantingService } from './planting-service.factory';

@Controller('gardens/:id/reminders')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenRemindersController {
  private readonly reminders: CareReminderService;
  private readonly plantings: PlantingService;
  private readonly done: DoneTaskService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.plantings = openPlantingService(bundle.db);
    this.reminders = openCareReminderService(bundle.db);
    const events = new CareEventRepository(bundle.db);
    this.done = new DoneTaskService(new GardenMembershipRepository(bundle.db), {
      listDone: (gardenId, since, limit) => events.listDone(gardenId, since, limit),
    });
  }

  /** Watering follows the property's weather; rain covers a wet due day (ADR 0035). */
  @Get()
  @Returns(reminderListSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: asOfQuerySchema }) query: AsOfQuery,
  ) {
    return this.reminders.list(id, user.id, query.asOf);
  }

  /** Tasks done in the last 30 days, and by whom (ADR 0062). */
  @Get('done')
  @Returns(doneTaskListSchema)
  recentlyDone(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: asOfQuerySchema }) query: AsOfQuery,
  ) {
    return this.done.recent(id, user.id, query.asOf);
  }

  @Post('complete')
  @HttpCode(204)
  @ApiNoContentResponse()
  async complete(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: reminderMutationSchema }) body: ReminderMutation,
  ) {
    await this.reminders.complete(id, user.id, body.plantingId, body.kind, body.dueOn);
    if (body.kind === 'harvest') {
      try {
        await this.plantings.update(user.id, id, body.plantingId, {
          harvestedOn: body.dueOn,
        });
      } catch {
        /* the care event still stands when the harvest date cannot be stored */
      }
    }
    // A done Sow task marks the planting planted (ADR 0040), on the day it was done.
    if (body.kind === 'sow') {
      await this.plantings.update(user.id, id, body.plantingId, {
        plantedOn: body.doneOn ?? body.dueOn,
      });
    }
  }

  @Post('undo')
  @HttpCode(204)
  @ApiNoContentResponse()
  async undo(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: reminderMutationSchema }) body: ReminderMutation,
  ) {
    await this.reminders.undo(id, user.id, body.plantingId, body.kind, body.dueOn);
    if (body.kind === 'harvest') {
      await this.plantings.update(user.id, id, body.plantingId, { harvestedOn: null });
    }
    // Undoing it makes the planting planned again.
    if (body.kind === 'sow') {
      await this.plantings.update(user.id, id, body.plantingId, { plantedOn: null });
    }
  }

  @Post('dismiss')
  @HttpCode(204)
  @ApiNoContentResponse()
  async dismiss(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: reminderMutationSchema }) body: ReminderMutation,
  ) {
    await this.reminders.dismiss(id, user.id, body.plantingId, body.kind, body.dueOn);
  }

  /** Not a problem here: this property's Scout tasks leave the pest out (ADR 0047). */
  @Post('ignore-pest')
  @HttpCode(204)
  @ApiNoContentResponse()
  async ignorePest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: pestMutationSchema }) body: PestMutationDto,
  ) {
    await this.reminders.ignorePest(id, user.id, body.pestId);
  }

  /** Names a pest marked not a problem here again. */
  @Post('restore-pest')
  @HttpCode(204)
  @ApiNoContentResponse()
  async restorePest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: pestMutationSchema }) body: PestMutationDto,
  ) {
    await this.reminders.ignorePest(id, user.id, body.pestId, true);
  }
}

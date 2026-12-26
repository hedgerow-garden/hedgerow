import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import type { CalendarService } from '@hedgerow/planting-calendar';
import { type AppDatabase } from '@hedgerow/database';
import {
  calendarAddSchema,
  calendarListQuerySchema,
  calendarSchema,
  type CalendarAddParsed,
  type CalendarListQueryParsed,
} from '@hedgerow/shared-types';
import { openCalendarService } from './calendar-service.factory';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { season } from './season-query';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('gardens/:id/calendar')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenCalendarController {
  private readonly calendar: CalendarService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.calendar = openCalendarService(bundle.db);
  }

  @Get()
  @Returns(calendarSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: calendarListQuerySchema }) query: CalendarListQueryParsed,
    @Query('season') seasonRaw?: string,
  ) {
    return this.calendar.list(
      user.id,
      id,
      query.page,
      query.pageSize,
      new Date(),
      season(seasonRaw),
    );
  }

  /** 201 when the crop is new to the calendar; 200 when it was already there. */
  @Post()
  @Returns(calendarSchema, { status: 201 })
  @ApiOkResponse({ standardSchema: calendarSchema })
  async add(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: calendarAddSchema }) body: CalendarAddParsed,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.calendar.add(user.id, id, body.plantId, body.seasonYear);
    res.status(result.created ? 201 : 200);
    return result.calendar;
  }

  @Delete(':plantId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantId', idOf('Plant')) plantId: string,
    @Query('season') seasonRaw?: string,
  ) {
    return this.calendar.remove(user.id, id, plantId, season(seasonRaw));
  }
}

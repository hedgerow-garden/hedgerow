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
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import { domainError, type CalendarService } from '@hedgerow/planting-calendar';
import { type AppDatabase } from '@hedgerow/database';
import { calendarAddSchema, calendarListQuerySchema } from '@hedgerow/shared-types';
import { openCalendarService } from './calendar-service.factory';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { season } from './season-query';
import { idOf } from '../common/ids';

@Controller('gardens/:id/calendar')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenCalendarController {
  private readonly calendar: CalendarService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.calendar = openCalendarService(bundle.db);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
    @Query('season') seasonRaw?: string,
  ) {
    const parsed = calendarListQuerySchema.safeParse({ page: pageRaw, pageSize: pageSizeRaw });
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', 'Invalid list query');
    }
    return this.calendar.list(
      user.id,
      id,
      parsed.data.page,
      parsed.data.pageSize,
      new Date(),
      season(seasonRaw),
    );
  }

  @Post()
  async add(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = calendarAddSchema.safeParse(body);
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', 'Plant is required');
    }
    const result = await this.calendar.add(
      user.id,
      id,
      parsed.data.plantId,
      parsed.data.seasonYear,
    );
    res.status(result.created ? 201 : 200);
    return result.calendar;
  }

  @Delete(':plantId')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantId', idOf('Plant')) plantId: string,
    @Query('season') seasonRaw?: string,
  ) {
    return this.calendar.remove(user.id, id, plantId, season(seasonRaw));
  }
}

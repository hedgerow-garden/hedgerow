import {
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
import { ApiNoContentResponse, ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import { CalendarFeedService, domainError } from '@hedgerow/care-reminders';
import { CalendarFeedRepository } from '@hedgerow/care-data';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/gardens-data';
import { type AppDatabase } from '@hedgerow/database';
import {
  calendarFeedLinkSchema,
  calendarFeedSchema,
  type CalendarFeedDto,
  type CalendarFeedLinkDto,
} from '@hedgerow/shared-types';
import { Returns } from '../common/returns';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { localDay } from '../common/local-day';
import { openCalendarService } from './calendar-service.factory';
import { openCareReminderService } from './care-reminder-service.factory';
import { GardenMembershipGuard } from './garden-membership.guard';

/** Calendar links over the database, reading what the member can read (ADR 0055). */
function openCalendarFeedService(db: AppDatabase): CalendarFeedService {
  const memberships = new GardenMembershipRepository(db);
  const gardens = new GardenRepository(db);
  const reminders = openCareReminderService(db);
  const calendar = openCalendarService(db);
  return new CalendarFeedService(new CalendarFeedRepository(db), {
    isMember: async (gardenId, userId) => (await memberships.get(gardenId, userId)) !== null,
    gardenName: async (gardenId) => (await gardens.getById(gardenId))?.name ?? 'Garden',
    tasks: async (gardenId, userId, asOf) => (await reminders.list(gardenId, userId, asOf)).items,
    calendar: async (gardenId, userId) => {
      const dto = await calendar.list(userId, gardenId, 1, 200);
      return { seasonYear: dto.seasonYear ?? new Date().getFullYear(), entries: dto.entries };
    },
  });
}

/** A member's calendar link for a property: whether it is on, a new one, or off. */
@Controller('gardens/:id/calendar-feed')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenCalendarFeedController {
  private readonly feeds: CalendarFeedService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.feeds = openCalendarFeedService(bundle.db);
  }

  @Get()
  @Returns(calendarFeedSchema)
  status(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<CalendarFeedDto> {
    return this.feeds.status(user.id, id);
  }

  /** The token is in this answer only. */
  @Post()
  @HttpCode(201)
  @Returns(calendarFeedLinkSchema, { status: 201 })
  async make(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<CalendarFeedLinkDto> {
    return { token: await this.feeds.make(user.id, id) };
  }

  @Delete()
  @HttpCode(204)
  @ApiNoContentResponse()
  turnOff(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    return this.feeds.turnOff(user.id, id);
  }
}

/**
 * The feed a calendar app fetches. It cannot sign in, so the token is the
 * key; it is in the query, which the request log never writes.
 */
@Controller('calendar.ics')
export class CalendarFeedController {
  private readonly feeds: CalendarFeedService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.feeds = openCalendarFeedService(bundle.db);
  }

  @Get()
  @ApiProduces('text/calendar')
  @ApiOkResponse({
    description: 'The iCalendar feed (RFC 5545).',
    content: { 'text/calendar': { schema: { type: 'string' } } },
  })
  async feed(@Query('token') token: unknown, @Res({ passthrough: true }) res: Response) {
    const now = new Date();
    const body =
      typeof token === 'string' ? await this.feeds.feed(token, localDay(now), now) : null;
    if (body === null) throw domainError('NOT_FOUND', 'No such calendar');
    res.set({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="hedgerow.ics"',
      'Cache-Control': 'no-store',
    });
    return body;
  }
}

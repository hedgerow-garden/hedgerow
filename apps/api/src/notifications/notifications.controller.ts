import { Body, Controller, Delete, Get, HttpCode, Inject, Put, UseGuards } from '@nestjs/common';
import { ApiNoContentResponse } from '@nestjs/swagger';
import type { AuthUser } from '@hedgerow/auth';
import { domainError } from '@hedgerow/gardens';
import { NotificationRepository } from '@hedgerow/care-data';
import { type AppDatabase } from '@hedgerow/database';
import {
  emailDigestSchema,
  notificationSettingsSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  timeZoneSchema,
  type NotificationSettingsDto,
  type PushSubscriptionDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { Returns } from '../common/returns';
import { DATABASE } from '../database/database.tokens';
import { notificationConfig, type NotificationConfig } from './notification-config';

/** A member's own reminder settings; nothing here reads or changes another member's. */
@Controller('notifications')
@UseGuards(SessionGuard)
export class NotificationsController {
  private readonly repo: NotificationRepository;
  private readonly config: NotificationConfig;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.repo = new NotificationRepository(bundle.db);
    this.config = notificationConfig();
  }

  @Get()
  @Returns(notificationSettingsSchema)
  async settings(@CurrentUser() user: AuthUser): Promise<NotificationSettingsDto> {
    const mine = await this.repo.settings(user.id);
    return {
      pushAvailable: this.config.push !== null,
      vapidPublicKey: this.config.push?.publicKey ?? null,
      emailAvailable: this.config.smtp !== null,
      emailDigest: mine.emailDigest,
      pushDevices: mine.pushDevices,
      reminderHour: this.config.reminderHour,
      timeZone: mine.timeZone,
    };
  }

  @Put('push')
  @HttpCode(204)
  @ApiNoContentResponse()
  async subscribe(
    @CurrentUser() user: AuthUser,
    @Body({ schema: pushSubscriptionSchema }) body: PushSubscriptionDto,
  ): Promise<void> {
    if (!this.config.push) throw domainError('VALIDATION_ERROR', 'Push reminders are not set up');
    await this.repo.addPush(user.id, {
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
    });
  }

  @Delete('push')
  @HttpCode(204)
  @ApiNoContentResponse()
  async unsubscribe(
    @CurrentUser() user: AuthUser,
    @Body({ schema: pushUnsubscribeSchema }) body: { endpoint: string },
  ): Promise<void> {
    await this.repo.removePushForUser(user.id, body.endpoint);
  }

  @Put('email')
  @HttpCode(204)
  @ApiNoContentResponse()
  async email(
    @CurrentUser() user: AuthUser,
    @Body({ schema: emailDigestSchema }) body: { enabled: boolean },
  ): Promise<void> {
    if (body.enabled && !this.config.smtp) {
      throw domainError('VALIDATION_ERROR', 'Email reminders are not set up');
    }
    await this.repo.setEmailDigest(user.id, body.enabled);
  }

  /** When reminders go out: the reminder hour of this zone's day (ADR 0061). */
  @Put('time-zone')
  @HttpCode(204)
  @ApiNoContentResponse()
  async timeZone(
    @CurrentUser() user: AuthUser,
    @Body({ schema: timeZoneSchema }) body: { timeZone: string },
  ): Promise<void> {
    await this.repo.setTimeZone(user.id, body.timeZone);
  }
}

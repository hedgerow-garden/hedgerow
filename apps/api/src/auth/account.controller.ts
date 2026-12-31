import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService, type AuthUser } from '@hedgerow/auth';
import { AuthLimits } from './auth-limits';
import { ApiNoContentResponse } from '@nestjs/swagger';
import {
  changePasswordSchema,
  deleteAccountSchema,
  conventionalOptionsSchema,
  unitsSchema,
  type ChangePassword,
  type DeleteAccount,
  type Units,
} from '@hedgerow/shared-types';
import { domainError } from '@hedgerow/gardens';
import { clearSessionCookie, throwIfLimited } from './auth.controller';
import { securityEvent } from '../common/security-log';
import { CurrentUser, SessionGuard } from './session.guard';

/** The signed-in member's own settings. */
@Controller('account')
@UseGuards(SessionGuard)
export class AccountController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthLimits) private readonly limits: AuthLimits,
  ) {}

  @Put('units')
  @HttpCode(204)
  @ApiNoContentResponse()
  async setUnits(
    @CurrentUser() user: AuthUser,
    @Body({ schema: unitsSchema }) body: { units: Units },
  ) {
    await this.auth.setUnits(user.id, body.units);
  }

  /** Remembers "Show conventional options" for the member (ADR 0044, #344). */
  @Put('conventional-options')
  @HttpCode(204)
  @ApiNoContentResponse()
  async setShowConventional(
    @CurrentUser() user: AuthUser,
    @Body({ schema: conventionalOptionsSchema }) body: { show: boolean },
  ) {
    await this.auth.setShowConventional(user.id, body.show);
  }

  /** Change the password; every other session is signed out. */
  @Put('password')
  @HttpCode(204)
  @ApiNoContentResponse()
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body({ schema: changePasswordSchema }) body: ChangePassword,
    @Req() req: Request,
  ) {
    throwIfLimited(await this.limits.wrongPassword.retryAfterMs(user.id), 'password_change', {
      user: user.id,
    });
    const token = (req as { cookies?: { og_session?: string } }).cookies?.og_session ?? '';
    const { currentPassword, newPassword } = body;
    if (!(await this.auth.changePassword(user.id, currentPassword, newPassword, token))) {
      await this.limits.wrongPassword.fail(user.id);
      securityEvent('password_change_failed', { user: user.id }, 'warn');
      // Not 401: that would read as a lapsed session and send the member to sign-in.
      throw domainError('VALIDATION_ERROR', 'The current password is not right.');
    }
    await this.limits.wrongPassword.clear(user.id);
    securityEvent('password_changed', { user: user.id });
  }

  /**
   * Delete the account. Refused (409) while the member owns a property others
   * also belong to; the message names those properties.
   */
  @Delete()
  @HttpCode(204)
  @ApiNoContentResponse()
  async deleteAccount(
    @CurrentUser() user: AuthUser,
    @Body({ schema: deleteAccountSchema }) body: DeleteAccount,
    @Res({ passthrough: true }) res: Response,
  ) {
    throwIfLimited(await this.limits.wrongPassword.retryAfterMs(user.id), 'account_delete', {
      user: user.id,
    });
    const result = await this.auth.deleteAccount(user.id, body.password);
    if (result.deleted) {
      await this.limits.wrongPassword.clear(user.id);
      securityEvent('account_deleted', { user: user.id });
      clearSessionCookie(res);
      return;
    }
    if (result.reason === 'wrong-password') {
      await this.limits.wrongPassword.fail(user.id);
      securityEvent('account_delete_failed', { user: user.id }, 'warn');
      throw domainError('VALIDATION_ERROR', 'The password is not right.');
    }
    throw domainError(
      'CONFLICT',
      `Others belong to ${result.properties.join(', ')}. Before deleting your account, ` +
        `transfer ownership to a member in Settings, or delete the property.`,
    );
  }
}

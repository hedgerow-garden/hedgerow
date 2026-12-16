import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import { domainError } from '@hedgerow/seasonal-plantings';
import type { AppDatabase } from '@hedgerow/database';
import { bedCreateSchema, bedPatchSchema } from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openBedService, openSoilTestService, parseSoilTest } from './planting-service.factory';
import { idOf } from '../common/ids';

@Controller('gardens/:id/beds')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenBedsController {
  private readonly beds: ReturnType<typeof openBedService>;
  private readonly soilTests: ReturnType<typeof openSoilTestService>;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.beds = openBedService(bundle.db);
    this.soilTests = openSoilTestService(bundle.db);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = bedCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', bedProblem(parsed.error.issues[0]));
    }
    const result = await this.beds.createBed(user.id, id, parsed.data);
    res.status(result.created ? 201 : 200);
    return result.bed;
  }

  @Patch(':bedId')
  rename(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Body() body: unknown,
  ) {
    const parsed = bedPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', bedProblem(parsed.error.issues[0]));
    }
    return this.beds.renameBed(user.id, id, bedId, parsed.data);
  }

  @Delete(':bedId')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
  ) {
    return this.beds.deleteBed(user.id, id, bedId);
  }

  @Post(':bedId/soil-tests')
  recordSoilTest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Body() body: unknown,
  ) {
    return this.soilTests.record(user.id, id, { bedId }, parseSoilTest(body));
  }

  /** Answers with the bed's latest test once this one is gone. */
  @Delete(':bedId/soil-tests/:testId')
  removeSoilTest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Param('testId', idOf('Soil test')) testId: string,
  ) {
    return this.soilTests.remove(user.id, id, { bedId }, testId);
  }
}

/** What is wrong with a bed sent to create or rename: its name, or the field named. */
export function bedProblem(issue: { path: PropertyKey[]; message: string } | undefined): string {
  const field = issue?.path[0];
  if (!issue || field === undefined || field === 'name') return 'Bed name is required';
  return `Check the bed's ${String(field)}: ${issue.message}`;
}

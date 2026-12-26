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
import { ApiNoContentResponse, ApiResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import type { AppDatabase } from '@hedgerow/database';
import {
  bedCreateSchema,
  bedPatchSchema,
  namedBedSchema,
  soilTestCreateSchema,
  soilTestRemovedSchema,
  soilTestSchema,
  type BedCreateParsed,
  type BedPatchParsed,
  type SoilTestCreateDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openBedService, openSoilTestService } from './planting-service.factory';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('gardens/:id/beds')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenBedsController {
  private readonly beds: ReturnType<typeof openBedService>;
  private readonly soilTests: ReturnType<typeof openSoilTestService>;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.beds = openBedService(bundle.db);
    this.soilTests = openSoilTestService(bundle.db);
  }

  /** A retried create with the same id answers 200 with the bed it made. */
  @Post()
  @Returns(namedBedSchema, { status: 201 })
  @ApiResponse({ status: 200, standardSchema: namedBedSchema })
  async create(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: bedCreateSchema }) body: BedCreateParsed,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.beds.createBed(user.id, id, body);
    res.status(result.created ? 201 : 200);
    return result.bed;
  }

  @Patch(':bedId')
  @Returns(namedBedSchema)
  rename(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Body({ schema: bedPatchSchema }) body: BedPatchParsed,
  ) {
    return this.beds.renameBed(user.id, id, bedId, body);
  }

  @Delete(':bedId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
  ) {
    return this.beds.deleteBed(user.id, id, bedId);
  }

  @Post(':bedId/soil-tests')
  @Returns(soilTestSchema, { status: 201 })
  recordSoilTest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Body({ schema: soilTestCreateSchema }) body: SoilTestCreateDto,
  ) {
    return this.soilTests.record(user.id, id, { bedId }, body);
  }

  /** Answers with the bed's latest test once this one is gone. */
  @Delete(':bedId/soil-tests/:testId')
  @Returns(soilTestRemovedSchema)
  removeSoilTest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('bedId', idOf('Bed')) bedId: string,
    @Param('testId', idOf('Soil test')) testId: string,
  ) {
    return this.soilTests.remove(user.id, id, { bedId }, testId);
  }
}

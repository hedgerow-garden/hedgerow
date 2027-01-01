import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import { domainError } from '@hedgerow/seasonal-plantings';
import type { AppDatabase } from '@hedgerow/database';
import {
  harvestLogSchema,
  harvestTotalsSchema,
  isIsoDate,
  plantingCreateSchema,
  plantingListQuerySchema,
  plantingListSchema,
  plantingPatchSchema,
  plantingRepeatPlanSchema,
  plantingRepeatResultSchema,
  plantingRepeatSchema,
  plantingSchema,
  type PlantingCreateParsed,
  type PlantingListQueryParsed,
  type PlantingPatchParsed,
} from '@hedgerow/shared-types';
import type { z } from 'zod';
import { season } from './season-query';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openPlantingService } from './planting-service.factory';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('gardens/:id/plantings')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenPlantingsController {
  private readonly plantings: ReturnType<typeof openPlantingService>;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.plantings = openPlantingService(bundle.db);
  }

  @Get()
  @Returns(plantingListSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: plantingListQuerySchema }) query: PlantingListQueryParsed,
    @Query('season') seasonRaw?: string,
  ) {
    return this.plantings.list(user.id, id, {
      page: query.page,
      pageSize: query.pageSize,
      seasonYear: season(seasonRaw),
    });
  }

  /** 201 for a new planting; 200 when its `clientMutationId` was already applied. */
  @Post()
  @Returns(plantingListSchema, { status: 201 })
  @ApiOkResponse({ standardSchema: plantingListSchema })
  async create(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: plantingCreateSchema }) body: PlantingCreateParsed,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.plantings.create(user.id, id, body);
    res.status(result.created ? 201 : 200);
    return result.list;
  }

  @Patch(':plantingId')
  @Returns(plantingSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantingId', idOf('Planting')) plantingId: string,
    @Body({ schema: plantingPatchSchema }) body: PlantingPatchParsed,
  ) {
    return this.plantings.update(user.id, id, plantingId, body);
  }

  /** The last sowing of this crop that ripens before frost, to suggest as a series' end. */
  @Get(':plantingId/repeat')
  @Returns(plantingRepeatPlanSchema)
  repeatPlan(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantingId', idOf('Planting')) plantingId: string,
  ) {
    return this.plantings.repeatPlan(user.id, id, plantingId);
  }

  /** Succession planting: sow it again every N weeks until a date. */
  @Post(':plantingId/repeat')
  @HttpCode(201)
  @Returns(plantingRepeatResultSchema, { status: 201 })
  repeat(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantingId', idOf('Planting')) plantingId: string,
    @Body({ schema: plantingRepeatSchema }) body: z.infer<typeof plantingRepeatSchema>,
  ) {
    return this.plantings.repeat(user.id, id, plantingId, body);
  }

  /** Log a harvest: the day, and optionally a weight in grams and a count (ADR 0038). */
  @Post(':plantingId/harvests')
  @HttpCode(201)
  @Returns(plantingSchema, { status: 201 })
  logHarvest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantingId', idOf('Planting')) plantingId: string,
    @Body({ schema: harvestLogSchema }) body: z.infer<typeof harvestLogSchema>,
  ) {
    return this.plantings.logHarvest(user.id, id, plantingId, body);
  }

  @Delete(':plantingId/harvests/:harvestedOn')
  @Returns(plantingSchema)
  deleteHarvest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantingId', idOf('Planting')) plantingId: string,
    @Param('harvestedOn') harvestedOn: string,
  ) {
    if (!isIsoDate(harvestedOn)) {
      throw domainError('VALIDATION_ERROR', 'Date must be YYYY-MM-DD');
    }
    return this.plantings.deleteHarvest(user.id, id, plantingId, harvestedOn);
  }

  @Delete(':plantingId')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('plantingId', idOf('Planting')) plantingId: string,
  ) {
    return this.plantings.remove(user.id, id, plantingId);
  }
}

/** A property's harvests by crop for one season (ADR 0038). */
@Controller('gardens/:id/harvests')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenHarvestsController {
  private readonly plantings: ReturnType<typeof openPlantingService>;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.plantings = openPlantingService(bundle.db);
  }

  @Get()
  @Returns(harvestTotalsSchema)
  totals(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('season') season?: string) {
    if (season !== undefined && !/^\d{4}$/.test(season)) {
      throw domainError('VALIDATION_ERROR', 'Season must be a year');
    }
    return this.plantings.harvestTotals(user.id, id, season ? Number(season) : undefined);
  }
}

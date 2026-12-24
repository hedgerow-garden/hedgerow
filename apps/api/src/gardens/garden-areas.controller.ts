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
  UseGuards,
} from '@nestjs/common';
import { ApiNoContentResponse } from '@nestjs/swagger';
import type { AuthUser } from '@hedgerow/auth';
import type { AppDatabase } from '@hedgerow/database';
import {
  areaCreateSchema,
  areaPatchSchema,
  propertyAreaSchema,
  soilTestCreateSchema,
  soilTestRemovedSchema,
  soilTestSchema,
  trayCreateSchema,
  traySchema,
  type AreaKind,
  type SoilTestCreateDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openBedService, openSoilTestService } from './planting-service.factory';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('gardens/:id')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenAreasController {
  private readonly beds: ReturnType<typeof openBedService>;
  private readonly soilTests: ReturnType<typeof openSoilTestService>;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.beds = openBedService(bundle.db);
    this.soilTests = openSoilTestService(bundle.db);
  }

  @Get('areas')
  @Returns(propertyAreaSchema, { isArray: true })
  listAreas(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.beds.listAreas(user.id, id);
  }

  @Post('areas')
  @Returns(propertyAreaSchema, { status: 201 })
  createArea(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: areaCreateSchema }) body: { kind: AreaKind },
  ) {
    return this.beds.createArea(user.id, id, body.kind);
  }

  @Patch('areas/:areaId')
  @Returns(propertyAreaSchema)
  renameArea(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('areaId', idOf('Area')) areaId: string,
    @Body({ schema: areaPatchSchema }) body: { name: string },
  ) {
    return this.beds.renameArea(user.id, id, areaId, body.name);
  }

  /** Only an empty area can go: one that holds beds or trays is refused (409). */
  @Delete('areas/:areaId')
  @HttpCode(204)
  @ApiNoContentResponse()
  deleteArea(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('areaId', idOf('Area')) areaId: string,
  ) {
    return this.beds.deleteArea(user.id, id, areaId);
  }

  @Get('trays')
  @Returns(traySchema, { isArray: true })
  listTrays(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.beds.listTrays(user.id, id);
  }

  @Post('trays')
  @Returns(traySchema, { status: 201 })
  createTray(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: trayCreateSchema }) body: { name: string },
  ) {
    return this.beds.createTray(user.id, id, body.name);
  }

  /** One sample of the area's ground; a bed whose soil differs takes its own (ADR 0033). */
  @Post('areas/:areaId/soil-tests')
  @Returns(soilTestSchema, { status: 201 })
  recordSoilTest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('areaId', idOf('Area')) areaId: string,
    @Body({ schema: soilTestCreateSchema }) body: SoilTestCreateDto,
  ) {
    return this.soilTests.record(user.id, id, { areaId }, body);
  }

  /** Answers with the area's latest test once this one is gone. */
  @Delete('areas/:areaId/soil-tests/:testId')
  @Returns(soilTestRemovedSchema)
  removeSoilTest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('areaId', idOf('Area')) areaId: string,
    @Param('testId', idOf('Soil test')) testId: string,
  ) {
    return this.soilTests.remove(user.id, id, { areaId }, testId);
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { climateLookupFor } from '@hedgerow/garden-place';
import type { GardenService } from '@hedgerow/gardens';
import { type AppDatabase } from '@hedgerow/database';
import { todayFor, type TodaySources } from '@hedgerow/reminder-delivery';
import { ApiNoContentResponse } from '@nestjs/swagger';
import {
  gardenCreateSchema,
  gardenDetailSchema,
  gardenListQuerySchema,
  gardenPageSchema,
  gardenPatchSchema,
  gardenWriteSchema,
  isIsoDate,
  todaySchema,
  type GardenCreateDto,
  type GardenListQuery,
  type GardenPatchDto,
  type TodayDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { Returns } from '../common/returns';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openGardenService } from './garden-service.factory';
import { todaySources } from './today-sources';

@Controller('gardens')
@UseGuards(SessionGuard)
export class GardensController {
  private readonly logger = new Logger(GardensController.name);
  private readonly gardens: GardenService;
  private readonly todaySources: TodaySources;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    const climate = climateLookupFor();
    this.gardens = openGardenService(bundle.db, climate);
    this.todaySources = todaySources(bundle.db);
  }

  @Get()
  @Returns(gardenPageSchema)
  async list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: gardenListQuerySchema }) query: GardenListQuery,
  ) {
    const started = Date.now();
    const result = await this.gardens.list(user.id, query.page, query.pageSize);
    this.logger.debug(`garden.list.assembly_ms=${Date.now() - started}`);
    return result;
  }

  @Get('today')
  @Returns(todaySchema)
  async today(@CurrentUser() user: AuthUser, @Query('asOf') asOfRaw?: string): Promise<TodayDto> {
    const asOf = isIsoDate(asOfRaw) ? asOfRaw : new Date().toISOString().slice(0, 10);
    return todayFor(this.todaySources, user.id, asOf);
  }

  @Post()
  @HttpCode(201)
  @Returns(gardenWriteSchema, { status: 201 })
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: gardenCreateSchema }) body: GardenCreateDto,
  ) {
    return this.gardens.create(user.id, body);
  }

  @Get(':id')
  @UseGuards(GardenMembershipGuard)
  @Returns(gardenDetailSchema)
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.gardens.get(user.id, id);
  }

  @Patch(':id')
  @UseGuards(GardenMembershipGuard)
  @Returns(gardenWriteSchema)
  patch(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: gardenPatchSchema }) body: GardenPatchDto,
  ) {
    return this.gardens.patch(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  @UseGuards(GardenMembershipGuard)
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.gardens.remove(user.id, id);
  }
}

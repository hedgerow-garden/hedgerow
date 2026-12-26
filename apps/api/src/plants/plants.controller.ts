import { Controller, Get, Inject, Logger, Param, Query, UseGuards } from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { CatalogService, PlantDetailService } from '@hedgerow/plant-catalog';
import type { CalendarService } from '@hedgerow/planting-calendar';
import {
  CatalogCompanionRepository,
  CatalogPestRepository,
  FavoriteRepository,
  PlantRepository,
} from '@hedgerow/plant-catalog-data';
import { GardenRepository } from '@hedgerow/gardens-data';
import { type AppDatabase } from '@hedgerow/database';
import {
  plantDetailSchema,
  plantFamilySchema,
  plantListQuerySchema,
  plantPageSchema,
  type PlantListQueryParsed,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { localDateOf } from '@hedgerow/shared-types';
import { DATABASE } from '../database/database.tokens';
import { openCalendarService } from '../gardens/calendar-service.factory';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('plants')
@UseGuards(SessionGuard)
export class PlantsController {
  private readonly logger = new Logger(PlantsController.name);
  private readonly catalog: CatalogService;
  private readonly details: PlantDetailService;
  private readonly calendar: CalendarService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    const plants = new PlantRepository(bundle.db);
    const favorites = new FavoriteRepository(bundle.db);
    this.catalog = new CatalogService(plants);
    const gardens = new GardenRepository(bundle.db);
    this.calendar = openCalendarService(bundle.db);
    this.details = new PlantDetailService(
      plants,
      favorites,
      {
        pairs: new CatalogCompanionRepository(bundle.db),
        zonesForUser: (userId) => gardens.zonesForUser(userId),
      },
      {
        catalog: new CatalogPestRepository(bundle.db),
        placesForUser: (userId) => gardens.placesForUser(userId),
      },
    );
  }

  @Get()
  @Returns(plantPageSchema)
  async list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: plantListQuerySchema }) query: PlantListQueryParsed,
  ) {
    const started = Date.now();
    const { sowNowFor: gardenId, asOf: asOfDate } = query;
    const keep = gardenId
      ? await this.calendar.sowableNow(user.id, gardenId, localDate(asOfDate))
      : undefined;
    const result = await this.catalog.list(query, keep);
    this.logger.debug(`plants.list.assembly_ms=${Date.now() - started}`);
    return result;
  }

  @Get('families')
  @Returns(plantFamilySchema, { isArray: true })
  families() {
    return this.catalog.families();
  }

  @Get(':id')
  @Returns(plantDetailSchema)
  async detail(@Param('id', idOf('Plant')) id: string, @CurrentUser() user: AuthUser) {
    const plant = await this.details.getById(id, user.id);
    if (!plant) {
      const err = new Error('Plant not found') as Error & { code: string };
      err.code = 'NOT_FOUND';
      throw err;
    }
    return plant;
  }
}

/** The member's local date, or the server's when the client sent none. */
function localDate(asOf: string | undefined): Date {
  if (!asOf) return new Date();
  return localDateOf(asOf);
}

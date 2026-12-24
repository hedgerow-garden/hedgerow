import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { deriveIndoorReminders } from '@hedgerow/care-reminders';
import { CareEventRepository } from '@hedgerow/care-data';
import { type AppDatabase } from '@hedgerow/database';
import { asOfQuerySchema, transplantListSchema } from '@hedgerow/shared-types';
import { Returns } from '../common/returns';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openPlantingService } from './planting-service.factory';

@Controller('gardens/:id/transplants')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenTransplantsController {
  private readonly plantings: ReturnType<typeof openPlantingService>;
  private readonly events: CareEventRepository;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.plantings = openPlantingService(bundle.db);
    this.events = new CareEventRepository(bundle.db);
  }

  /** `?asOf=` is the member's today; a missing or impossible date means the server's. */
  @Get()
  @Returns(transplantListSchema)
  async list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('asOf') asOfRaw?: string,
  ) {
    const parsed = asOfQuerySchema.safeParse({ asOf: asOfRaw });
    const asOf = parsed.success ? parsed.data.asOf : new Date().toISOString().slice(0, 10);
    const { myRole, plantings } = await this.plantings.listUnplacedTransplants(user.id, id);
    const eventRows = await this.events.listForGarden(id);
    const indoorReminders = deriveIndoorReminders(
      plantings.map((p) => ({
        plantingId: p.id,
        plantId: p.plantId,
        commonName: p.commonName,
        species: p.species,
        cultivar: p.cultivar,
        plantType: p.plantType,
        status: p.status,
        plantedOn: null,
        harvestedOn: null,
        daysToMaturity: null,
        waterIntervalDays: p.waterIntervalDays ?? null,
        fertilizeIntervalDays: p.fertilizeIntervalDays ?? null,
        startMethod: p.startMethod,
        indoorStartedOn: p.indoorStartedOn,
        placed: p.placement !== null,
      })),
      eventRows,
      asOf,
    );
    return { gardenId: id, myRole, plantings, indoorReminders };
  }
}

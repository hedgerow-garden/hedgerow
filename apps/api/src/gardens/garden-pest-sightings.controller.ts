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
  UseGuards,
} from '@nestjs/common';
import type { ZodType } from 'zod';
import type { AuthUser } from '@hedgerow/auth';
import type { PestSightingService } from '@hedgerow/pest-sightings';
import type { AppDatabase } from '@hedgerow/plant-catalog-data';
import {
  domainError,
  gardenPestSchema,
  pestSightingCreateSchema,
  pestSightingPatchSchema,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { idOf, isUuid } from '../common/ids';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openPestSightingService } from './pest-sighting-service.factory';

/** Today on the server, as YYYY-MM-DD; the service allows a day ahead for time zones. */
const today = () => new Date().toISOString().slice(0, 10);

/** Parses a body, answering the first problem as a validation error. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid request');
  }
  return parsed.data;
}

/** An optional `?bedId=`; anything but a uuid finds no bed. */
export function bedQuery(bedId: string | undefined): string | undefined {
  if (bedId === undefined || bedId === '') return undefined;
  if (!isUuid(bedId)) throw domainError('NOT_FOUND', 'Bed not found');
  return bedId;
}

/** Pest sightings, and a property's own pests (ADR 0051). */
@Controller('gardens/:id')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenPestSightingsController {
  private readonly sightings: PestSightingService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.sightings = openPestSightingService(bundle.db);
  }

  /** The pests a sighting can name; with `?bedId=`, those of the bed's crops first. */
  @Get('pests')
  lookup(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('bedId') bedId?: string) {
    return this.sightings.lookup(id, user.id, bedQuery(bedId));
  }

  /** A catalog pest's controls, with guidance for the property's country and zone. */
  @Get('pests/:pestId')
  guidance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('pestId') pestId: string,
  ) {
    return this.sightings.guidance(id, user.id, pestId);
  }

  @Get('own-pests')
  listOwnPests(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sightings.listGardenPests(id, user.id);
  }

  @Post('own-pests')
  addOwnPest(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    return this.sightings.addPest(id, user.id, parseBody(gardenPestSchema, body));
  }

  @Patch('own-pests/:pestId')
  changeOwnPest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('pestId', idOf('Pest')) pestId: string,
    @Body() body: unknown,
  ) {
    return this.sightings.changePest(id, user.id, pestId, parseBody(gardenPestSchema, body));
  }

  /** Refused (409) while sightings name the pest. */
  @Delete('own-pests/:pestId')
  @HttpCode(204)
  async deleteOwnPest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('pestId', idOf('Pest')) pestId: string,
  ) {
    await this.sightings.deletePest(id, user.id, pestId);
  }

  /** The property's sightings, newest first; with `?bedId=`, that bed's only. */
  @Get('pest-sightings')
  listSightings(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('bedId') bedId?: string,
  ) {
    return this.sightings.listSightings(id, user.id, bedQuery(bedId));
  }

  @Post('pest-sightings')
  record(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    return this.sightings.record(id, user.id, parseBody(pestSightingCreateSchema, body), today());
  }

  @Patch('pest-sightings/:sightingId')
  changeSighting(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('sightingId', idOf('Sighting')) sightingId: string,
    @Body() body: unknown,
  ) {
    return this.sightings.changeSighting(
      id,
      user.id,
      sightingId,
      parseBody(pestSightingPatchSchema, body),
      today(),
    );
  }

  @Delete('pest-sightings/:sightingId')
  @HttpCode(204)
  async deleteSighting(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('sightingId', idOf('Sighting')) sightingId: string,
  ) {
    await this.sightings.deleteSighting(id, user.id, sightingId);
  }
}

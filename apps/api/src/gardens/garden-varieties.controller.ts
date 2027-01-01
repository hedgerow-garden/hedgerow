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
import { VarietyService } from '@hedgerow/garden-varieties';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { VarietyRepository } from '@hedgerow/plantings-data';
import type { AppDatabase } from '@hedgerow/database';
import {
  gardenVarietiesSchema,
  gardenVarietyCreateSchema,
  gardenVarietyPatchSchema,
  gardenVarietySchema,
  type GardenVarietyCreateDto,
  type GardenVarietyPatchDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';

/** A property's own varieties of catalog plants (#308, ADR 0068). */
@Controller('gardens/:id/varieties')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenVarietiesController {
  private readonly varieties: VarietyService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.varieties = new VarietyService(
      new GardenMembershipRepository(bundle.db),
      new VarietyRepository(bundle.db),
    );
  }

  /** The varieties A to Z by plant, then by name. */
  @Get()
  @Returns(gardenVarietiesSchema)
  list(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.varieties.list(id, user.id);
  }

  @Post()
  @Returns(gardenVarietySchema, { status: 201 })
  add(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: gardenVarietyCreateSchema }) body: GardenVarietyCreateDto,
  ) {
    return this.varieties.add(id, user.id, body);
  }

  @Patch(':varietyId')
  @Returns(gardenVarietySchema)
  change(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('varietyId', idOf('Variety')) varietyId: string,
    @Body({ schema: gardenVarietyPatchSchema }) body: GardenVarietyPatchDto,
  ) {
    return this.varieties.change(id, user.id, varietyId, body);
  }

  /** Refused with 409 while a planting or seed packet uses the variety. */
  @Delete(':varietyId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('varietyId', idOf('Variety')) varietyId: string,
  ) {
    await this.varieties.remove(id, user.id, varietyId);
  }
}

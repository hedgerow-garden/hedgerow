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
import { ApiNoContentResponse } from '@nestjs/swagger';
import type { AuthUser } from '@hedgerow/auth';
import type { SeedPacketService } from '@hedgerow/seed-packets';
import type { AppDatabase } from '@hedgerow/database';
import {
  seedPacketCreateSchema,
  seedPacketPatchSchema,
  seedPacketSchema,
  seedPacketsQuerySchema,
  seedPacketsSchema,
  type SeedPacketCreateDto,
  type SeedPacketPatchDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openSeedPacketService } from './seed-packet-service.factory';

/** The member's today from `?asOf=`, or the server's when the client sent none. */
const today = (asOf?: string) => asOf ?? new Date().toISOString().slice(0, 10);

/** A property's seed packets (#307, ADR 0065). `?asOf=` is the member's today. */
@Controller('gardens/:id/seed-packets')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenSeedPacketsController {
  private readonly packets: SeedPacketService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.packets = openSeedPacketService(bundle.db);
  }

  /** The packets A to Z, each with whether it is still good and can be sown this week. */
  @Get()
  @Returns(seedPacketsSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: seedPacketsQuerySchema }) query: { asOf?: string },
  ) {
    return this.packets.list(id, user.id, today(query.asOf));
  }

  @Post()
  @Returns(seedPacketSchema, { status: 201 })
  add(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: seedPacketsQuerySchema }) query: { asOf?: string },
    @Body({ schema: seedPacketCreateSchema }) body: SeedPacketCreateDto,
  ) {
    return this.packets.add(id, user.id, body, today(query.asOf));
  }

  @Patch(':packetId')
  @Returns(seedPacketSchema)
  change(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('packetId', idOf('Seed packet')) packetId: string,
    @Query({ schema: seedPacketsQuerySchema }) query: { asOf?: string },
    @Body({ schema: seedPacketPatchSchema }) body: SeedPacketPatchDto,
  ) {
    return this.packets.change(id, user.id, { id: packetId, patch: body }, today(query.asOf));
  }

  @Delete(':packetId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('packetId', idOf('Seed packet')) packetId: string,
  ) {
    await this.packets.remove(id, user.id, packetId);
  }
}

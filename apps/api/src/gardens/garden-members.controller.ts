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
import type { AuthUser } from '@hedgerow/auth';
import { MembershipService } from '@hedgerow/gardens';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/gardens-data';
import { type AppDatabase } from '@hedgerow/database';
import { ApiNoContentResponse } from '@nestjs/swagger';
import {
  gardenInviteSchema,
  gardenMemberPatchSchema,
  memberListSchema,
  memberSchema,
  type GardenInviteDto,
  type GardenMemberPatchDto,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('gardens/:id/members')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenMembersController {
  private readonly memberships: MembershipService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.memberships = new MembershipService(
      new GardenRepository(bundle.db),
      new GardenMembershipRepository(bundle.db),
    );
  }

  @Get()
  @Returns(memberListSchema)
  list(@CurrentUser() user: AuthUser, @Param('id') gardenId: string) {
    return this.memberships.list(user.id, gardenId);
  }

  @Post()
  @HttpCode(201)
  @Returns(memberSchema, { status: 201 })
  invite(
    @CurrentUser() user: AuthUser,
    @Param('id') gardenId: string,
    @Body({ schema: gardenInviteSchema }) body: GardenInviteDto,
  ) {
    return this.memberships.invite(user.id, gardenId, body);
  }

  @Patch(':userId')
  @Returns(memberSchema)
  patchMember(
    @CurrentUser() user: AuthUser,
    @Param('id') gardenId: string,
    @Param('userId', idOf('Member')) userId: string,
    @Body({ schema: gardenMemberPatchSchema }) body: GardenMemberPatchDto,
  ) {
    return this.memberships.patchMember(user.id, gardenId, userId, body);
  }

  @Delete(':userId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param('id') gardenId: string,
    @Param('userId', idOf('Member')) userId: string,
  ) {
    return this.memberships.removeMember(user.id, gardenId, userId);
  }
}

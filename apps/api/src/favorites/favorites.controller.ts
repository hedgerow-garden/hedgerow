import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { FavoritesService } from '@hedgerow/plant-favorites';
import { FavoriteRepository, PlantRepository } from '@hedgerow/plant-catalog-data';
import { type AppDatabase } from '@hedgerow/database';
import { domainError, favoriteMutationSchema } from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { idOf } from '../common/ids';

@Controller('favorites')
@UseGuards(SessionGuard)
export class FavoritesController {
  private readonly favorites: FavoritesService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.favorites = new FavoritesService(
      new FavoriteRepository(bundle.db),
      new PlantRepository(bundle.db),
    );
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
  ) {
    return this.favorites.list(
      user.id,
      pageRaw ? Number(pageRaw) : 1,
      pageSizeRaw ? Number(pageSizeRaw) : 20,
    );
  }

  @Put(':plantId')
  async add(
    @CurrentUser() user: AuthUser,
    @Param('plantId', idOf('Plant')) plantId: string,
    @Body() body: unknown,
  ) {
    const parsed = favoriteMutationSchema.safeParse(body ?? {});
    if (!parsed.success) throw domainError('VALIDATION_ERROR', 'Invalid favorite request');
    return this.favorites.add(user.id, plantId, parsed.data.clientMutationId);
  }

  @Delete(':plantId')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('plantId', idOf('Plant')) plantId: string) {
    await this.favorites.remove(user.id, plantId);
  }
}

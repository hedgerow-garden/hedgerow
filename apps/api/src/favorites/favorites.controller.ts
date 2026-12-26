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
import { ApiBody, ApiNoContentResponse } from '@nestjs/swagger';
import {
  favoriteMutationSchema,
  favoritePageSchema,
  favoriteSchema,
  favoriteListQuerySchema,
  type FavoriteMutation,
  type GardenListQuery,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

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
  @Returns(favoritePageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: favoriteListQuerySchema }) query: GardenListQuery,
  ) {
    return this.favorites.list(user.id, query.page, query.pageSize);
  }

  @Put(':plantId')
  @Returns(favoriteSchema)
  // The schema allows no body; the document would otherwise mark one required.
  @ApiBody({ required: false })
  async add(
    @CurrentUser() user: AuthUser,
    @Param('plantId', idOf('Plant')) plantId: string,
    @Body({ schema: favoriteMutationSchema }) body: FavoriteMutation,
  ) {
    return this.favorites.add(user.id, plantId, body?.clientMutationId);
  }

  @Delete(':plantId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@CurrentUser() user: AuthUser, @Param('plantId', idOf('Plant')) plantId: string) {
    await this.favorites.remove(user.id, plantId);
  }
}

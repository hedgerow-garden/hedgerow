import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { FixturePlaceLookup, NominatimPlaceLookup, type PlaceLookup } from '@hedgerow/garden-place';
import {
  placeCandidateSchema,
  placeLookupBodySchema,
  placeLookupSchema,
  placePinBodySchema,
  type PlaceCandidateDto,
  type PlaceLookupDto,
} from '@hedgerow/shared-types';
import type { z } from 'zod';
import { SessionGuard } from '../auth/session.guard';
import { Returns } from '../common/returns';

@Controller('places')
@UseGuards(SessionGuard)
export class PlacesController {
  private readonly places: PlaceLookup;

  constructor() {
    this.places =
      process.env['PLACE_PROVIDER'] === 'live'
        ? new NominatimPlaceLookup()
        : new FixturePlaceLookup();
  }

  /** Street addresses for a property, or with `scope: area` any place, to centre the pin map on. */
  @Post('lookup')
  @HttpCode(200)
  @Returns(placeLookupSchema)
  lookupPlace(
    @Body({ schema: placeLookupBodySchema }) body: z.infer<typeof placeLookupBodySchema>,
  ): Promise<PlaceLookupDto> {
    return this.places.lookup(body.query, body.scope);
  }

  /** The place for a point pinned on the map, for a home whose address cannot be found (#506). */
  @Post('pin')
  @HttpCode(200)
  @Returns(placeCandidateSchema)
  pinPlace(
    @Body({ schema: placePinBodySchema }) body: z.infer<typeof placePinBodySchema>,
  ): Promise<PlaceCandidateDto> {
    return this.places.atPin(body.latitude, body.longitude);
  }
}

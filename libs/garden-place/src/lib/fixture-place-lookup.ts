import type { PlaceCandidateDto, PlaceLookupDto, PlaceScope } from '@hedgerow/shared-types';
import {
  HONOLULU_PLACE,
  HONOLULU_QUERY,
  MAIN_STREET_PLACES,
  MAIN_STREET_QUERY,
  WASHINGTON_AREA,
  WASHINGTON_AREA_QUERY,
  WASHINGTON_PLACE,
  WASHINGTON_QUERY,
} from './fixtures';
import { pinPlace } from './pin';
import {
  PLACE_NOT_FOUND_MESSAGE,
  PlaceLookupError,
  STREET_ADDRESS_MESSAGE,
  type PlaceLookup,
} from './ports';

/** How far from Washington, DC (in degrees, about 50 km) a pin is named after it. */
const WASHINGTON_REACH = 0.5;

/**
 * Answers the fixed test addresses (Washington, DC, Honolulu, a street with
 * several matches) without a network; used by tests and the e2e stack, never in
 * production.
 */
export class FixturePlaceLookup implements PlaceLookup {
  async lookup(query: string, scope: PlaceScope = 'street'): Promise<PlaceLookupDto> {
    const trimmed = query.trim();
    if (trimmed === WASHINGTON_QUERY) {
      return { candidates: [WASHINGTON_PLACE], truncated: false };
    }
    if (trimmed === HONOLULU_QUERY) {
      return { candidates: [HONOLULU_PLACE], truncated: false };
    }
    if (trimmed === MAIN_STREET_QUERY) {
      return { candidates: MAIN_STREET_PLACES, truncated: false };
    }
    if (trimmed === WASHINGTON_AREA_QUERY) {
      if (scope === 'area') return { candidates: [WASHINGTON_AREA], truncated: false };
      throw new PlaceLookupError('VALIDATION_ERROR', STREET_ADDRESS_MESSAGE);
    }
    if (trimmed === 'France') {
      throw new PlaceLookupError('VALIDATION_ERROR', STREET_ADDRESS_MESSAGE);
    }
    throw new PlaceLookupError('VALIDATION_ERROR', PLACE_NOT_FOUND_MESSAGE);
  }

  /** A pin near Washington, DC takes its postal code, so the test climate applies; one elsewhere is named by its point. */
  async atPin(latitude: number, longitude: number): Promise<PlaceCandidateDto> {
    const nearWashington =
      Math.abs(latitude - WASHINGTON_AREA.latitude) < WASHINGTON_REACH &&
      Math.abs(longitude - WASHINGTON_AREA.longitude) < WASHINGTON_REACH;
    return pinPlace(
      latitude,
      longitude,
      nearWashington
        ? {
            name: WASHINGTON_AREA.formattedAddress,
            postalCode: WASHINGTON_PLACE.postalCode,
            countryCode: 'US',
          }
        : null,
    );
  }
}

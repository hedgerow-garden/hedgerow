import type { PlaceLookupDto } from '@hedgerow/shared-types';
import {
  HONOLULU_PLACE,
  HONOLULU_QUERY,
  MAIN_STREET_PLACES,
  MAIN_STREET_QUERY,
  WASHINGTON_PLACE,
  WASHINGTON_QUERY,
} from './fixtures';
import {
  PLACE_NOT_FOUND_MESSAGE,
  PlaceLookupError,
  STREET_ADDRESS_MESSAGE,
  type PlaceLookup,
} from './ports';

/**
 * Answers the fixed test addresses (Washington, DC, Honolulu, a street with
 * several matches) without a network; used by tests and the e2e stack, never in
 * production.
 */
export class FixturePlaceLookup implements PlaceLookup {
  async lookup(query: string): Promise<PlaceLookupDto> {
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
    if (trimmed === 'France') {
      throw new PlaceLookupError('VALIDATION_ERROR', STREET_ADDRESS_MESSAGE);
    }
    throw new PlaceLookupError('VALIDATION_ERROR', PLACE_NOT_FOUND_MESSAGE);
  }
}

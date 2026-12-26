import type { PlaceCandidateDto, PlaceLookupDto, PlaceScope } from '@hedgerow/shared-types';
import { pinPlace } from './pin';
import {
  PLACE_NOT_FOUND_MESSAGE,
  PLACE_UNAVAILABLE_MESSAGE,
  PlaceLookupError,
  STREET_ADDRESS_MESSAGE,
  type PlaceLookup,
} from './ports';

const USER_AGENT = 'Hedgerow/1.0 (garden place lookup)';

interface NominatimAddress {
  house_number?: string;
  postcode?: string;
  country_code?: string;
}

interface NominatimResult {
  display_name?: string;
  lat?: string;
  lon?: string;
  osm_type?: string;
  osm_id?: number;
  addresstype?: string;
  address?: NominatimAddress;
}

type Answer = PlaceLookupDto | PlaceCandidateDto;

/** Nominatim's usage policy: at most one request a second, and cache results. */
const MIN_GAP_MS = 1000;
const CACHE_MS = 60 * 60 * 1000;
const CACHE_ENTRIES = 200;
/** About ten seconds of waiting at one request a second. */
const MAX_WAITING = 10;
const PLACE_BUSY_MESSAGE = 'Place lookup is busy. Try again in a minute.';

export interface LookupClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: LookupClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Finds street addresses with OpenStreetMap's Nominatim, within its usage
 * policy: at most one request a second, queued, and recent answers cached.
 */
export class NominatimPlaceLookup implements PlaceLookup {
  /** Answers by query or pin, newest last, so the oldest is dropped first. */
  private readonly cache = new Map<string, { at: number; answer: Answer }>();
  private queue: Promise<void> = Promise.resolve();
  private lastRequestAt = -Infinity;
  /** Lookups queued and not yet started. */
  private waiting = 0;

  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly clock: LookupClock = realClock,
  ) {}

  lookup(query: string, scope: PlaceScope = 'street'): Promise<PlaceLookupDto> {
    return this.cached(`${scope}:${query.trim().toLowerCase()}`, () => this.search(query, scope));
  }

  atPin(latitude: number, longitude: number): Promise<PlaceCandidateDto> {
    const pin = pinPlace(latitude, longitude, null);
    return this.cached(pin.placeId, () => this.reverse(pin.latitude, pin.longitude));
  }

  private async cached<T extends Answer>(key: string, work: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && this.clock.now() - hit.at < CACHE_MS) return hit.answer as T;
    const answer = await this.inTurn(work);
    this.cache.delete(key);
    this.cache.set(key, { at: this.clock.now(), answer });
    if (this.cache.size > CACHE_ENTRIES) {
      this.cache.delete(this.cache.keys().next().value as string);
    }
    return answer;
  }

  /**
   * Runs one request at a time, at least a second after the last began. At
   * most {@link MAX_WAITING} wait, so one member sending searches or pins in a
   * loop cannot hold everyone's lookups up for minutes or grow the queue
   * without end; past that a lookup is refused as busy.
   */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (this.waiting >= MAX_WAITING) {
      return Promise.reject(new PlaceLookupError('SERVICE_UNAVAILABLE', PLACE_BUSY_MESSAGE));
    }
    this.waiting += 1;
    const turn = this.queue.then(async () => {
      this.waiting -= 1;
      const wait = this.lastRequestAt + MIN_GAP_MS - this.clock.now();
      if (wait > 0) await this.clock.sleep(wait);
      this.lastRequestAt = this.clock.now();
      return work();
    });
    this.queue = turn.then(
      () => undefined,
      () => undefined,
    );
    return turn;
  }

  private async search(query: string, scope: PlaceScope): Promise<PlaceLookupDto> {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '10');
    url.searchParams.set('q', query.trim());
    const payload = await this.request(url);
    if (!Array.isArray(payload)) {
      throw new PlaceLookupError('SERVICE_UNAVAILABLE', PLACE_UNAVAILABLE_MESSAGE);
    }
    const results = (payload as NominatimResult[]).filter(isLocated);
    if (results.length === 0) {
      throw new PlaceLookupError('VALIDATION_ERROR', PLACE_NOT_FOUND_MESSAGE);
    }
    const usable = scope === 'area' ? results : results.filter(isStreetLevel);
    if (usable.length === 0) {
      throw new PlaceLookupError('VALIDATION_ERROR', STREET_ADDRESS_MESSAGE);
    }
    return {
      candidates: usable.slice(0, 5).map(toCandidate),
      truncated: usable.length > 5,
    };
  }

  /** Nominatim answers a point with nothing near it with `{ error }`; the pin is then named by its coordinates. */
  private async reverse(latitude: number, longitude: number): Promise<PlaceCandidateDto> {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    // Village and suburb level: enough to recognise, not a neighbour's house.
    url.searchParams.set('zoom', '14');
    url.searchParams.set('lat', String(latitude));
    url.searchParams.set('lon', String(longitude));
    const payload = await this.request(url);
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new PlaceLookupError('SERVICE_UNAVAILABLE', PLACE_UNAVAILABLE_MESSAGE);
    }
    const result = payload as NominatimResult;
    const name = result.display_name?.trim();
    if (!name) return pinPlace(latitude, longitude, null);
    const { postalCode, countryCode } = toCandidate(result);
    return pinPlace(latitude, longitude, { name, postalCode, countryCode });
  }

  private async request(url: URL): Promise<unknown> {
    try {
      const response = await this.fetchFn(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) {
        throw new Error(`nominatim ${response.status}`);
      }
      return await response.json();
    } catch {
      throw new PlaceLookupError('SERVICE_UNAVAILABLE', PLACE_UNAVAILABLE_MESSAGE);
    }
  }
}

/** A result the household can be shown and the map can centre on. */
function isLocated(result: NominatimResult): boolean {
  const isCoordinate = (value?: string) => !!value?.trim() && Number.isFinite(Number(value));
  return !!result.display_name?.trim() && isCoordinate(result.lat) && isCoordinate(result.lon);
}

function isStreetLevel(result: NominatimResult): boolean {
  const house = result.address?.house_number?.trim();
  if (house) return true;
  return result.addresstype === 'house' || result.addresstype === 'building';
}

function toCandidate(result: NominatimResult): PlaceCandidateDto {
  const country = result.address?.country_code?.trim();
  return {
    formattedAddress: result.display_name ?? '',
    latitude: Number(result.lat),
    longitude: Number(result.lon),
    placeId: `${result.osm_type ?? ''}/${result.osm_id ?? ''}`,
    postalCode: result.address?.postcode?.trim() ? result.address.postcode : null,
    countryCode: country ? country.toUpperCase() : null,
  };
}

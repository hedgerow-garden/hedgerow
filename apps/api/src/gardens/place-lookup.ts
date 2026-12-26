import { FixturePlaceLookup, NominatimPlaceLookup, type PlaceLookup } from '@hedgerow/garden-place';

let shared: PlaceLookup | null = null;

/**
 * The place provider: Nominatim when `PLACE_PROVIDER=live`, else the fixture.
 * One instance for the whole API, so its one-request-a-second limit covers
 * members' lookups and the country fill-in together.
 */
export function placeLookup(): PlaceLookup {
  shared ??= isLivePlaces() ? new NominatimPlaceLookup() : new FixturePlaceLookup();
  return shared;
}

/** Whether places come from the live provider rather than the fixture. */
export function isLivePlaces(): boolean {
  return process.env['PLACE_PROVIDER'] === 'live';
}

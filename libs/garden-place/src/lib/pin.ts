import type { PlaceCandidateDto } from '@hedgerow/shared-types';

/** Five decimal places: about a metre, finer than a pin dropped by hand. */
const DECIMALS = 5;

/** What a reverse lookup found near a pin; `null` when nothing was named there. */
export interface PinSurroundings {
  name: string;
  postalCode: string | null;
  countryCode: string | null;
}

/**
 * The place for a point a household pinned on the map, for a home whose
 * address is not in OpenStreetMap (#506).
 *
 * @param near - What a reverse lookup named around the point; `null` when
 *   nothing was found (open sea, or an unmapped area), so the place is named
 *   by its coordinates.
 * @returns A place whose id is `pin:` and the rounded point.
 */
export function pinPlace(
  latitude: number,
  longitude: number,
  near: PinSurroundings | null,
): PlaceCandidateDto {
  const lat = Number(latitude.toFixed(DECIMALS));
  const lon = Number(longitude.toFixed(DECIMALS));
  const point = `${lat.toFixed(DECIMALS)}, ${lon.toFixed(DECIMALS)}`;
  const name = near?.name.trim();
  return {
    // ponytail: a long name is cut to the 300 characters a place may hold.
    formattedAddress: (name ? `Pin near ${name}` : `Pin at ${point}`).slice(0, 300),
    latitude: lat,
    longitude: lon,
    placeId: `pin:${lat.toFixed(DECIMALS)},${lon.toFixed(DECIMALS)}`,
    postalCode: near?.postalCode ?? null,
    countryCode: near?.countryCode ?? null,
  };
}

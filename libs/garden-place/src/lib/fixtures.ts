import type { PlaceCandidateDto } from '@hedgerow/shared-types';

export const WASHINGTON_QUERY = '1600 Pennsylvania Avenue NW, Washington, DC';

export const WASHINGTON_PLACE: PlaceCandidateDto = {
  formattedAddress: '1600 Pennsylvania Avenue NW, Washington, DC 20500, USA',
  latitude: 38.8977,
  longitude: -77.0365,
  placeId: 'fixture-washington',
  postalCode: '20500',
  countryCode: 'US',
};

export const HONOLULU_QUERY = '1 Aloha Tower Drive, Honolulu, HI';

/** A frost-free garden: zone 12, no frost dates, warm all year. */
export const HONOLULU_PLACE: PlaceCandidateDto = {
  formattedAddress: '1 Aloha Tower Drive, Honolulu, HI 96813, USA',
  latitude: 21.3069,
  longitude: -157.8583,
  placeId: 'fixture-honolulu',
  postalCode: '96813',
  countryCode: 'US',
};

export const MAIN_STREET_QUERY = '100 Main Street';

export const MAIN_STREET_PLACES: PlaceCandidateDto[] = [
  {
    formattedAddress: '100 Main Street, Springfield, IL 62701, USA',
    latitude: 39.799,
    longitude: -89.644,
    placeId: 'fixture-main-il',
    postalCode: '62701',
    countryCode: 'US',
  },
  {
    formattedAddress: '100 Main Street, Springfield, MA 01103, USA',
    latitude: 42.101,
    longitude: -72.59,
    placeId: 'fixture-main-ma',
    postalCode: '01103',
    countryCode: 'US',
  },
];

/** A town, not a street address: only an `area` search finds it, to centre the pin map. */
export const WASHINGTON_AREA_QUERY = 'Washington, DC';

export const WASHINGTON_AREA: PlaceCandidateDto = {
  formattedAddress: 'Washington, District of Columbia, United States',
  latitude: 38.8951,
  longitude: -77.0364,
  placeId: 'fixture-washington-area',
  postalCode: null,
  countryCode: 'US',
};

/** Whether a point is the Washington, DC test place, to within about 10 m. */
export function isWashingtonPoint(latitude: number, longitude: number): boolean {
  return (
    Math.abs(latitude - WASHINGTON_PLACE.latitude) < 0.0001 &&
    Math.abs(longitude - WASHINGTON_PLACE.longitude) < 0.0001
  );
}

// Properties saved before their country was kept (ADR 0045) get it from their
// pin, once, without the household doing anything (#343).
import { storedCountryCode } from './garden-service';

/** A property with a pin and no country yet. */
export interface PinnedProperty {
  id: string;
  latitude: number;
  longitude: number;
}

/** Where properties without a country are found, and their country saved. */
export interface CountryStore {
  pinnedWithoutCountry(): Promise<PinnedProperty[]>;
  setCountry(gardenId: string, countryCode: string): Promise<void>;
  /** Remembers that the property's pin names no country, until the pin moves. */
  markNoCountry(gardenId: string): Promise<void>;
}

/** What a place provider says about a pin, in this library's words. */
export interface PinCountries {
  /** @returns The country there as the provider gives it; `null` when it names none. */
  countryAt(latitude: number, longitude: number): Promise<string | null>;
}

/**
 * Looks up the country of each pinned property that has none, one at a time,
 * and saves the ones found. A failed lookup is passed to `onError` and the
 * rest go on; that property is tried again the next time this runs. A pin
 * that names no country (out at sea) is remembered and not asked about again.
 *
 * @returns How many properties got a country.
 * @see ADR 0045
 */
export async function fillMissingCountries(
  store: CountryStore,
  places: PinCountries,
  onError: (gardenId: string, err: unknown) => void,
): Promise<number> {
  let filled = 0;
  for (const property of await store.pinnedWithoutCountry()) {
    try {
      const country = storedCountryCode(
        await places.countryAt(property.latitude, property.longitude),
      );
      if (!country) {
        await store.markNoCountry(property.id);
        continue;
      }
      await store.setCountry(property.id, country);
      filled += 1;
    } catch (err) {
      onError(property.id, err);
    }
  }
  return filled;
}

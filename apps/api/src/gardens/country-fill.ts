import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { AppDatabase } from '@hedgerow/database';
import { fillMissingCountries } from '@hedgerow/gardens';
import { GardenRepository } from '@hedgerow/gardens-data';
import { DATABASE } from '../database/database.tokens';
import { isLivePlaces, placeLookup } from './place-lookup';

/**
 * Once the API is up, gives properties saved before their country was kept
 * the country of their pin (ADR 0045, #343), in the background so start-up
 * does not wait on the place provider. Only with the live provider: the
 * fixture would make up a country.
 */
@Injectable()
export class CountryFill implements OnApplicationBootstrap {
  private readonly logger = new Logger(CountryFill.name);

  constructor(@Inject(DATABASE) private readonly bundle: { db: AppDatabase }) {}

  onApplicationBootstrap() {
    if (isLivePlaces()) void this.run();
  }

  /** @returns How many properties got a country. */
  async run(): Promise<number> {
    const places = placeLookup();
    const filled = await fillMissingCountries(
      new GardenRepository(this.bundle.db),
      { countryAt: async (lat, lon) => (await places.atPin(lat, lon)).countryCode ?? null },
      (gardenId, err) =>
        this.logger.warn(`places.country_fill_failed garden=${gardenId} ${String(err)}`),
    ).catch((err: unknown) => {
      // The next start tries again; a household only sees the labelled nearest region meanwhile.
      this.logger.warn(`places.country_fill_failed ${String(err)}`);
      return 0;
    });
    if (filled) this.logger.log(`places.country_filled count=${filled}`);
    return filled;
  }
}

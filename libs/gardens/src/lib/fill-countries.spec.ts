import { describe, expect, it } from 'vitest';
import { fillMissingCountries, type CountryStore, type PinnedProperty } from './fill-countries';

function store(properties: PinnedProperty[]) {
  const saved = new Map<string, string>();
  const missed: string[] = [];
  const countries: CountryStore = {
    pinnedWithoutCountry: async () => properties,
    setCountry: async (id, code) => {
      saved.set(id, code);
    },
    markNoCountry: async (id) => {
      missed.push(id);
    },
  };
  return { countries, saved, missed };
}

const at = (id: string, latitude: number): PinnedProperty => ({ id, latitude, longitude: 0 });

describe('fillMissingCountries', () => {
  it('saves the upper-cased country of each pin, and remembers a pin that names none', async () => {
    const { countries, saved, missed } = store([at('g1', 1), at('g2', 2), at('g3', 3)]);
    const named: Record<number, string | null> = { 1: 'nz', 2: null, 3: 'Not a code' };
    const filled = await fillMissingCountries(
      countries,
      { countryAt: async (latitude) => named[latitude] ?? null },
      () => undefined,
    );
    expect(filled).toBe(1);
    expect([...saved]).toEqual([['g1', 'NZ']]);
    expect(missed).toEqual(['g2', 'g3']);
  });

  it('goes on past a failed lookup and reports it', async () => {
    const { countries, saved } = store([at('g1', 1), at('g2', 2)]);
    const failures: string[] = [];
    const filled = await fillMissingCountries(
      countries,
      {
        countryAt: async (latitude) => {
          if (latitude === 1) throw new Error('busy');
          return 'US';
        },
      },
      (id) => failures.push(id),
    );
    expect(filled).toBe(1);
    expect(failures).toEqual(['g1']);
    expect([...saved]).toEqual([['g2', 'US']]);
  });

  it('asks about one pin at a time, so the provider’s rate limit holds', async () => {
    const { countries } = store([at('g1', 1), at('g2', 2), at('g3', 3)]);
    let inFlight = 0;
    let most = 0;
    await fillMissingCountries(
      countries,
      {
        countryAt: async () => {
          inFlight += 1;
          most = Math.max(most, inFlight);
          await Promise.resolve();
          inFlight -= 1;
          return 'US';
        },
      },
      () => undefined,
    );
    expect(most).toBe(1);
  });
});

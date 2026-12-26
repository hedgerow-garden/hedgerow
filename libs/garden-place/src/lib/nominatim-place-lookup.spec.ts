import { describe, expect, it } from 'vitest';
import { NominatimPlaceLookup, type LookupClock } from './nominatim-place-lookup';

const street = [
  {
    display_name: '12 Main Street, Springfield',
    lat: '40.1',
    lon: '-89.6',
    osm_type: 'node',
    osm_id: 1,
    addresstype: 'house',
    address: { house_number: '12', country_code: 'us' },
  },
];

/** A clock that only moves when the lookup sleeps, and a fetch that records when it ran. */
function setup() {
  let now = 0;
  const startedAt: number[] = [];
  const clock: LookupClock = {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  };
  const fetchFn = (async () => {
    startedAt.push(now);
    return new Response(JSON.stringify(street), { status: 200 });
  }) as typeof fetch;
  return {
    lookup: new NominatimPlaceLookup(fetchFn, clock),
    startedAt,
    advance: (ms: number) => (now += ms),
  };
}

describe('NominatimPlaceLookup', () => {
  it('reads street-level results', async () => {
    const { lookup } = setup();
    const answer = await lookup.lookup('12 Main Street');
    expect(answer.candidates[0]).toMatchObject({ latitude: 40.1, longitude: -89.6 });
  });

  it('sends at most one request a second, as Nominatim asks', async () => {
    const { lookup, startedAt } = setup();
    await Promise.all([lookup.lookup('1 A St'), lookup.lookup('2 B St'), lookup.lookup('3 C St')]);
    expect(startedAt).toEqual([0, 1000, 2000]);
  });

  it('answers a repeated search from its cache for an hour', async () => {
    const { lookup, startedAt, advance } = setup();
    await lookup.lookup('12 Main Street');
    advance(59 * 60 * 1000);
    await lookup.lookup('  12 MAIN street ');
    expect(startedAt).toHaveLength(1);
    advance(2 * 60 * 1000);
    await lookup.lookup('12 Main Street');
    expect(startedAt).toHaveLength(2);
  });

  it('keeps the queue moving after a failed request', async () => {
    let calls = 0;
    const clock: LookupClock = { now: () => 0, sleep: async () => undefined };
    const fetchFn = (async () => {
      calls += 1;
      if (calls === 1) throw new Error('network down');
      return new Response(JSON.stringify(street), { status: 200 });
    }) as typeof fetch;
    const lookup = new NominatimPlaceLookup(fetchFn, clock);
    await expect(lookup.lookup('1 A St')).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    await expect(lookup.lookup('2 B St')).resolves.toBeTruthy();
  });

  it('answers a town only for an area search', async () => {
    const town = [
      { display_name: 'Little Hamlet, Shire', lat: '52.1', lon: '-1.2', addresstype: 'village' },
    ];
    const fetchFn = (async () =>
      new Response(JSON.stringify(town), { status: 200 })) as typeof fetch;
    const clock: LookupClock = { now: () => 0, sleep: async () => undefined };
    const lookup = new NominatimPlaceLookup(fetchFn, clock);
    await expect(lookup.lookup('Little Hamlet')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    const area = await lookup.lookup('Little Hamlet', 'area');
    expect(area.candidates[0]).toMatchObject({ latitude: 52.1, longitude: -1.2 });
  });

  it('names a pin after the reverse lookup, or by its point when nothing is there', async () => {
    const answers = [
      {
        display_name: 'Little Hamlet, Shire, England, United Kingdom',
        address: { postcode: 'AB1 2CD', country_code: 'gb' },
      },
      { error: 'Unable to geocode' },
    ];
    const urls: string[] = [];
    const fetchFn = (async (url: URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify(answers.shift()), { status: 200 });
    }) as unknown as typeof fetch;
    const clock: LookupClock = { now: () => 0, sleep: async () => undefined };
    const lookup = new NominatimPlaceLookup(fetchFn, clock);
    await expect(lookup.atPin(52.123456, -1.234567)).resolves.toEqual({
      formattedAddress: 'Pin near Little Hamlet, Shire, England, United Kingdom',
      latitude: 52.12346,
      longitude: -1.23457,
      placeId: 'pin:52.12346,-1.23457',
      postalCode: 'AB1 2CD',
      countryCode: 'GB',
    });
    expect(urls[0]).toContain('/reverse?');
    await expect(lookup.atPin(10, -30)).resolves.toMatchObject({
      formattedAddress: 'Pin at 10.00000, -30.00000',
      countryCode: null,
    });
    // The same pin again is answered from the cache.
    await lookup.atPin(52.123456, -1.234567);
    expect(urls).toHaveLength(2);
  });

  it('reports the service as unavailable when a pin lookup fails', async () => {
    const fetchFn = (async () => new Response('busy', { status: 503 })) as typeof fetch;
    const clock: LookupClock = { now: () => 0, sleep: async () => undefined };
    const lookup = new NominatimPlaceLookup(fetchFn, clock);
    await expect(lookup.atPin(1, 1)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });

  it('refuses a lookup as busy once ten are queued, so one member cannot hold everyone up', async () => {
    const clock: LookupClock = { now: () => 0, sleep: async () => undefined };
    // No request answers, so every later one waits behind the first.
    const fetchFn = (() => new Promise<Response>(() => undefined)) as typeof fetch;
    const lookup = new NominatimPlaceLookup(fetchFn, clock);
    const burst = Array.from({ length: 10 }, (_, i) =>
      lookup.lookup(`${i} Main St`).catch(() => 'refused'),
    );
    await expect(lookup.atPin(1, 1)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: 'Place lookup is busy. Try again in a minute.',
    });
    // The ten already queued were not refused.
    expect(await Promise.race([Promise.any(burst), Promise.resolve('waiting')])).toBe('waiting');
  });
});

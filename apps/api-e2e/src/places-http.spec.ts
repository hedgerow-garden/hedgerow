import { describe, expect, test } from 'vitest';
import { liveEnabled, LiveClient } from './live-http';

// #506: a property whose address cannot be found is pinned on a map, or has no location.
describe.skipIf(!liveEnabled)('places http', () => {
  async function signedIn(prefix: string): Promise<LiveClient> {
    const client = new LiveClient();
    const res = await client.post('/api/auth/register', {
      data: { email: `${prefix}-${Date.now()}@example.com`, password: 'password123' },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return client;
  }

  test('place routes need a session', async () => {
    const anonymous = new LiveClient();
    expect(
      (await anonymous.post('/api/places/pin', { data: { latitude: 1, longitude: 1 } })).status(),
    ).toBe(401);
  });

  test('a lookup asks for an address, and an area search finds a town', async () => {
    const client = await signedIn('places-lookup');
    const blank = await client.post('/api/places/lookup', { data: { query: ' ' } });
    expect(blank.status()).toBe(400);
    expect(await blank.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', message: 'A garden address is required' },
    });
    const street = await client.post('/api/places/lookup', { data: { query: 'Washington, DC' } });
    expect(street.status()).toBe(400);
    const area = await client.post('/api/places/lookup', {
      data: { query: 'Washington, DC', scope: 'area' },
    });
    expect(area.status()).toBe(200);
    expect(((await area.json()) as { candidates: unknown[] }).candidates[0]).toMatchObject({
      countryCode: 'US',
    });
  });

  test('a pin is named after what is near it, and must be on the globe', async () => {
    const client = await signedIn('places-pin');
    const pin = await client.post('/api/places/pin', {
      data: { latitude: 38.9, longitude: -77.1 },
    });
    expect(pin.status()).toBe(200);
    expect(await pin.json()).toEqual({
      formattedAddress: 'Pin near Washington, District of Columbia, United States',
      latitude: 38.9,
      longitude: -77.1,
      placeId: 'pin:38.90000,-77.10000',
      postalCode: '20500',
      countryCode: 'US',
    });
    const off = await client.post('/api/places/pin', { data: { latitude: 91, longitude: 0 } });
    expect(off.status()).toBe(400);
    expect(await off.json()).toMatchObject({ error: { message: 'Pin a point on the map' } });
  });

  test('a property is created with no place, or at a pin with its climate', async () => {
    const client = await signedIn('places-garden');
    const bare = await client.post('/api/gardens', {
      data: { name: 'Off the map', hardinessZone: 5 },
    });
    expect(bare.status(), await bare.text()).toBe(201);
    expect(await bare.json()).toMatchObject({ place: null, hardinessZone: 5 });

    const pin = (await (
      await client.post('/api/places/pin', { data: { latitude: 38.9, longitude: -77.1 } })
    ).json()) as { placeId: string };
    const pinned = await client.post('/api/gardens', { data: { name: 'Pinned', place: pin } });
    expect(pinned.status(), await pinned.text()).toBe(201);
    expect(await pinned.json()).toMatchObject({
      place: { placeId: pin.placeId },
      hardinessZone: 8,
    });
  });
});

import { TestBed } from '@angular/core/testing';
import type { PlaceCandidateDto } from '@hedgerow/shared-types';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEAFLET_MAPS, type LeafletMaps } from './leaflet';
import { PlacePin } from './place-pin';

const pin: PlaceCandidateDto = {
  formattedAddress: 'Pin near Little Hamlet',
  latitude: 52.1,
  longitude: -1.2,
  placeId: 'pin:52.10000,-1.20000',
  postalCode: null,
  countryCode: 'GB',
};

async function render(start: PlaceCandidateDto | null = null) {
  const api = {
    lookupPlace: vi.fn(async () => ({
      candidates: [{ ...pin, placeId: 'town' }],
      truncated: false,
    })),
    pinPlace: vi.fn(async () => pin),
  };
  TestBed.configureTestingModule({ providers: [{ provide: GardensApiService, useValue: api }] });
  const fixture = TestBed.createComponent(PlacePin);
  fixture.componentRef.setInput('start', start);
  const picked: PlaceCandidateDto[] = [];
  fixture.componentInstance.picked.subscribe((place) => picked.push(place));
  fixture.autoDetectChanges();
  await settled(fixture);
  // Leaflet loads on its own; wait for the map before the test moves it.
  await vi.waitFor(() =>
    expect(fixture.nativeElement.querySelector('.leaflet-container')).not.toBeNull(),
  );
  const el: HTMLElement = fixture.nativeElement;
  const button = (label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === label)!;
  const field = (name: string) => el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const type = (name: string, value: string) => {
    const input = field(name);
    input.value = value;
    input.dispatchEvent(new Event(name === 'pinTown' ? 'input' : 'change'));
  };
  return { api, fixture, el, picked, button, field, type, text: () => el.textContent };
}

describe('PlacePin', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens on the world and will not pin until zoomed in to a garden', async () => {
    const view = await render();
    expect(view.field('pinLatitude').value).toBe('20');
    view.button('Use this spot').click();
    await settled(view.fixture);
    expect(view.text()).toContain('Zoom in until you can see your garden');
    expect(view.api.pinPlace).not.toHaveBeenCalled();
  });

  it('pins typed coordinates and hands the named place on', async () => {
    const view = await render();
    view.type('pinLatitude', '52.123456');
    view.type('pinLongitude', '-1.234567');
    await settled(view.fixture);
    view.button('Use this spot').click();
    await settled(view.fixture);
    expect(view.api.pinPlace).toHaveBeenCalledWith(52.12346, -1.23457);
    expect(view.picked).toEqual([pin]);
  });

  it('says what a latitude and longitude may be when they are off the globe', async () => {
    const view = await render();
    view.type('pinLatitude', '95');
    await settled(view.fixture);
    expect(view.text()).toContain('Type a latitude from -90 to 90');
  });

  it("opens on the property's current place", async () => {
    const view = await render({ ...pin, latitude: 40.5, longitude: -80.25 });
    expect(view.field('pinLatitude').value).toBe('40.5');
    expect(view.field('pinLongitude').value).toBe('-80.25');
  });

  it('moves the map to a nearby town found by an area search', async () => {
    const view = await render();
    view.type('pinTown', 'Little Hamlet');
    view.button('Find on the map').click();
    await settled(view.fixture);
    expect(view.api.lookupPlace).toHaveBeenCalledWith('Little Hamlet', 'area');
    expect(view.field('pinLatitude').value).toBe('52.1');
  });

  it('asks for a town before searching, and shows why a search failed', async () => {
    const view = await render();
    view.button('Find on the map').click();
    await settled(view.fixture);
    expect(view.text()).toContain('Type a nearby town or village.');
    view.api.lookupPlace.mockRejectedValueOnce(new Error('That address could not be found'));
    view.type('pinTown', 'Nowhere');
    view.button('Find on the map').click();
    await settled(view.fixture);
    expect(view.text()).toContain('could not be found');
  });

  it("moves the map to the device's location, or says it could not be read", async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) =>
      ok({ coords: { latitude: 51.5, longitude: -0.1 } } as GeolocationPosition),
    );
    vi.stubGlobal('navigator', { onLine: true, geolocation: { getCurrentPosition } });
    const view = await render();
    view.button('Use my location').click();
    await settled(view.fixture);
    expect(view.field('pinLatitude').value).toBe('51.5');

    getCurrentPosition.mockImplementationOnce(
      (_ok: PositionCallback, fail?: PositionErrorCallback | null) =>
        fail?.({ code: 1 } as GeolocationPositionError),
    );
    view.button('Use my location').click();
    await settled(view.fixture);
    expect(view.text()).toContain('Your location could not be read');
  });

  it('says so when the browser cannot share its location', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const view = await render();
    view.button('Use my location').click();
    await settled(view.fixture);
    expect(view.text()).toContain('This browser cannot share its location');
  });

  it('shows why a pin could not be named, and can be cancelled', async () => {
    const view = await render({ ...pin });
    view.api.pinPlace.mockRejectedValueOnce(new Error('Place lookup is unavailable'));
    view.button('Use this spot').click();
    await settled(view.fixture);
    expect(view.text()).toContain('Could not pin that spot');
    expect(view.picked).toEqual([]);
    const cancelled = vi.fn();
    view.fixture.componentInstance.cancelled.subscribe(cancelled);
    view.button('Cancel').click();
    expect(cancelled).toHaveBeenCalled();
  });

  it('says so when the map cannot load, as when offline', async () => {
    const offline = {
      load: async () => Promise.reject(new Error('Failed to fetch')),
      addTiles: () => undefined,
    } as unknown as LeafletMaps;
    TestBed.configureTestingModule({
      providers: [
        { provide: GardensApiService, useValue: {} },
        { provide: LEAFLET_MAPS, useValue: offline },
      ],
    });
    const fixture = TestBed.createComponent(PlacePin);
    fixture.autoDetectChanges();
    await settled(fixture);
    expect(fixture.nativeElement.textContent).toContain(
      'The map could not load. Try again when you are online.',
    );
  });
});

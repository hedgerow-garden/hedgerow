import { TestBed } from '@angular/core/testing';
import type { PlaceCandidateDto } from '@hedgerow/shared-types';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { LEAFLET_MAPS, type LeafletMaps } from './leaflet';
import { PlaceMap, type PlaceMapStatus } from './place-map';

/** A stand-in for Leaflet that records the map and lets a test fire tile events. */
const state = {
  fail: false,
  tileHandlers: new Map<string, () => void>(),
  setView: [] as unknown[],
  setLatLng: [] as unknown[],
};
const fakeL = {
  map: () => ({
    setView: (...args: unknown[]) => state.setView.push(args),
    remove: () => undefined,
  }),
  circleMarker: () => ({
    addTo() {
      return this;
    },
    setLatLng: (point: unknown) => state.setLatLng.push(point),
  }),
};
const fakeMaps = {
  load: async () => {
    if (state.fail) throw new Error('offline');
    return fakeL;
  },
  addTiles: () => ({
    on: (event: string, handler: () => void) => state.tileHandlers.set(event, handler),
  }),
} as unknown as LeafletMaps;

const place: PlaceCandidateDto = {
  formattedAddress: '1 Main St',
  latitude: 38.9,
  longitude: -77,
  placeId: 'p1',
  postalCode: null,
  countryCode: 'US',
};

async function render() {
  TestBed.configureTestingModule({ providers: [{ provide: LEAFLET_MAPS, useValue: fakeMaps }] });
  const fixture = TestBed.createComponent(PlaceMap);
  fixture.componentRef.setInput('place', place);
  const statuses: PlaceMapStatus[] = [];
  fixture.componentInstance.status.subscribe((status) => statuses.push(status));
  fixture.autoDetectChanges();
  await settled(fixture);
  return { fixture, statuses, el: fixture.nativeElement as HTMLElement };
}

describe('PlaceMap', () => {
  afterEach(() => {
    state.fail = false;
    state.tileHandlers.clear();
    state.setView.length = 0;
    state.setLatLng.length = 0;
  });

  it('names the place it shows, for screen readers', async () => {
    const { el } = await render();
    const map = el.querySelector('.garden-map')!;
    expect(map.getAttribute('role')).toBe('region');
    expect(map.getAttribute('aria-label')).toBe('Map of 1 Main St');
    expect(map.getAttribute('data-latitude')).toBe('38.9');
  });

  it('is ready once a tile has loaded', async () => {
    const { statuses } = await render();
    state.tileHandlers.get('tileload')!();
    state.tileHandlers.get('load')!();
    expect(statuses).toEqual(['ready']);
  });

  it('is unavailable when every tile failed', async () => {
    const { statuses } = await render();
    state.tileHandlers.get('load')!();
    expect(statuses).toEqual(['unavailable']);
  });

  it('is unavailable when the map code cannot load', async () => {
    state.fail = true;
    const { statuses } = await render();
    expect(statuses).toEqual(['unavailable']);
  });

  it('moves the map and its marker to a new place, and counts its tiles afresh', async () => {
    const { fixture, statuses } = await render();
    state.tileHandlers.get('tileload')!();
    fixture.componentRef.setInput('place', { ...place, latitude: 40, longitude: -80 });
    await settled(fixture);
    expect(state.setView.at(-1)).toEqual([[40, -80], 16]);
    expect(state.setLatLng.at(-1)).toEqual([40, -80]);
    state.tileHandlers.get('load')!();
    expect(statuses).toEqual(['unavailable']);
  });
});

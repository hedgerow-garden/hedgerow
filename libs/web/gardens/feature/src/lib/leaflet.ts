import { InjectionToken } from '@angular/core';
import type * as Leaflet from 'leaflet';

/** OpenStreetMap's tiles, with the attribution its usage policy asks for (ADR 0060). */
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Leaflet, loaded on demand so no map weighs on the first page.
 *
 * @throws When the browser cannot fetch the map code (offline).
 */
async function loadLeaflet(): Promise<typeof Leaflet> {
  const loaded = await import('leaflet');
  // Leaflet 1.x is CommonJS: the production bundle hands it over as `default`,
  // the test runner as the module itself.
  return ('default' in loaded ? loaded.default : loaded) ?? loaded;
}

/** Adds OpenStreetMap's tiles to a map. */
function addTiles(leaflet: typeof Leaflet, map: Leaflet.Map): Leaflet.TileLayer {
  return leaflet.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
}

/** How the maps get Leaflet and its tiles; tests provide a stand-in. */
export interface LeafletMaps {
  load(): Promise<typeof Leaflet>;
  addTiles(leaflet: typeof Leaflet, map: Leaflet.Map): Leaflet.TileLayer;
}

/** Leaflet, loaded on demand, with OpenStreetMap's tiles. */
export const LEAFLET_MAPS = new InjectionToken<LeafletMaps>('LEAFLET_MAPS', {
  providedIn: 'root',
  factory: () => ({ load: loadLeaflet, addTiles }),
});

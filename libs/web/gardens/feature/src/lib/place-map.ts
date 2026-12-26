import {
  Component,
  ElementRef,
  ViewEncapsulation,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import type * as Leaflet from 'leaflet';
import type { PlaceCandidateDto } from '@hedgerow/shared-types';
import { LEAFLET_MAPS } from './leaflet';

/** Close enough to see the garden and the streets or fields around it. */
const PLACE_ZOOM = 16;

/** Whether the map showed: `ready` once its tiles loaded, `unavailable` if none could. */
export type PlaceMapStatus = 'ready' | 'unavailable';

/**
 * A property's place on the map, with a marker, so the household can check it
 * before saving (ADR 0016, ADR 0060). It says whether it could show: a place
 * is only confirmed on a map the household has seen.
 */
@Component({
  selector: 'og-place-map',
  standalone: true,
  styleUrl: './maps.css',
  // Leaflet builds the map's DOM itself, so its styles cannot be scoped.
  encapsulation: ViewEncapsulation.None,
  template: `
    <div
      #map
      class="garden-map"
      role="region"
      [attr.aria-label]="'Map of ' + place().formattedAddress"
      [attr.data-latitude]="place().latitude"
      [attr.data-longitude]="place().longitude"
    ></div>
  `,
})
export class PlaceMap implements OnDestroy {
  private readonly leaflet = inject(LEAFLET_MAPS);
  readonly place = input.required<PlaceCandidateDto>();
  readonly status = output<PlaceMapStatus>();
  private readonly mapElement = viewChild.required<ElementRef<HTMLElement>>('map');
  private map: Leaflet.Map | null = null;
  private marker: Leaflet.CircleMarker | null = null;
  private tiles: Leaflet.TileLayer | null = null;
  private destroyed = false;
  /** Tiles loaded since the place last changed. */
  private loadedTiles = 0;

  private readonly follow = effect(() => {
    const place = this.place();
    untracked(() => void this.show(place));
  });

  ngOnDestroy() {
    this.destroyed = true;
    this.map?.remove();
    this.map = null;
  }

  private async show(place: PlaceCandidateDto) {
    const point: [number, number] = [place.latitude, place.longitude];
    this.loadedTiles = 0;
    if (this.map) {
      this.map.setView(point, PLACE_ZOOM);
      this.marker?.setLatLng(point);
      return;
    }
    let L: typeof Leaflet;
    try {
      L = await this.leaflet.load();
    } catch {
      this.status.emit('unavailable');
      return;
    }
    if (this.destroyed || this.map) return;
    const map = L.map(this.mapElement().nativeElement, { center: point, zoom: PLACE_ZOOM });
    this.marker = L.circleMarker(point, { radius: 8, weight: 3 }).addTo(map);
    this.tiles = this.leaflet.addTiles(L, map);
    this.tiles.on('tileload', () => (this.loadedTiles += 1));
    // `load` fires once every tile in view has loaded or failed.
    this.tiles.on('load', () => this.status.emit(this.loadedTiles > 0 ? 'ready' : 'unavailable'));
    this.map = map;
  }
}

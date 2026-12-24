import {
  Component,
  ElementRef,
  ViewEncapsulation,
  inject,
  input,
  output,
  signal,
  viewChild,
  type AfterViewInit,
  type OnDestroy,
} from '@angular/core';
import type { Map as LeafletMap } from 'leaflet';
import type { PlaceCandidateDto } from '@hedgerow/shared-types';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { errorMessage } from '@hedgerow/web-shared-data-access';

/** Closer than this the map shows streets and fields, so a pin lands on a garden, not a county. */
const PIN_ZOOM = 14;
const WORLD = { latitude: 20, longitude: 0, zoom: 2 };
const DECIMALS = 5;

/**
 * A map to pin a property whose address cannot be found (#506). The household
 * moves the map until the cross at its centre is on the garden: by dragging,
 * the arrow keys, a nearby town, their device's location, or typed
 * coordinates. "Use this spot" names the point and emits it as a place.
 *
 * Leaflet loads only when the map opens, so it never weighs on the first page.
 */
@Component({
  selector: 'og-place-pin',
  standalone: true,
  styleUrl: './place-pin.css',
  // Leaflet builds the map's DOM itself, so its styles cannot be scoped.
  encapsulation: ViewEncapsulation.None,
  template: `
    <fieldset class="stack">
      <legend>Pin your property on the map</legend>
      <p class="muted">
        Move the map until the cross is on your garden, then choose Use this spot. With the map
        focused, the arrow keys move it and + and − zoom.
      </p>
      <div class="place-pin-point">
        <input
          name="pinTown"
          aria-label="Nearby town or village"
          placeholder="Nearby town or village"
          [value]="townQuery()"
          (input)="townQuery.set($any($event.target).value)"
          (keydown.enter)="$event.preventDefault(); findTown()"
        />
        <button type="button" class="btn btn-secondary" (click)="findTown()" [disabled]="busy()">
          Find on the map
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          (click)="useMyLocation()"
          [disabled]="busy()"
        >
          Use my location
        </button>
      </div>
      <div class="place-pin-frame">
        <div #map class="place-pin-map" aria-label="Map of where to pin the property"></div>
        <span class="place-pin-cross" aria-hidden="true"></span>
      </div>
      <div class="place-pin-point">
        <label>
          Latitude
          <input
            type="number"
            name="pinLatitude"
            min="-90"
            max="90"
            step="0.00001"
            [value]="latitude()"
            (change)="typed($any($event.target).value, longitude())"
          />
        </label>
        <label>
          Longitude
          <input
            type="number"
            name="pinLongitude"
            min="-180"
            max="180"
            step="0.00001"
            [value]="longitude()"
            (change)="typed(latitude(), $any($event.target).value)"
          />
        </label>
      </div>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      <p>
        <button
          type="button"
          class="btn btn-primary"
          (click)="usePin()"
          [attr.aria-busy]="busy() || null"
          [disabled]="busy()"
        >
          Use this spot
        </button>
        <button type="button" class="btn btn-secondary" (click)="cancelled.emit()">Cancel</button>
      </p>
    </fieldset>
  `,
})
export class PlacePin implements AfterViewInit, OnDestroy {
  private readonly api = inject(GardensApiService);
  private readonly mapElement = viewChild.required<ElementRef<HTMLElement>>('map');
  /** Where the map opens: the property's current place, or the whole world. */
  readonly start = input<PlaceCandidateDto | null>(null);
  readonly picked = output<PlaceCandidateDto>();
  readonly cancelled = output();
  readonly latitude = signal(WORLD.latitude);
  readonly longitude = signal(WORLD.longitude);
  readonly zoom = signal(WORLD.zoom);
  readonly townQuery = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  private map: LeafletMap | null = null;
  private destroyed = false;

  ngAfterViewInit() {
    const start = this.start();
    if (start) this.centre(start.latitude, start.longitude, PIN_ZOOM + 2);
    void this.openMap();
  }

  private async openMap() {
    const loaded = await import('leaflet');
    // Leaflet 1.x is CommonJS: the production bundle hands it over as `default`,
    // the test runner as the module itself.
    const L = (('default' in loaded ? loaded.default : loaded) ?? loaded) as typeof loaded;
    if (this.destroyed) return;
    const map = L.map(this.mapElement().nativeElement, {
      center: [this.latitude(), this.longitude()],
      zoom: this.zoom(),
      worldCopyJump: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on('moveend', () => {
      const centre = map.getCenter().wrap();
      this.centre(centre.lat, centre.lng, map.getZoom());
    });
    // A tap or click brings that point under the cross.
    map.on('click', (event) => map.panTo(event.latlng));
    this.map = map;
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.map?.remove();
    this.map = null;
  }

  /** Moves the map to typed coordinates, when they are on the globe. */
  typed(latitude: number | string, longitude: number | string) {
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      this.error.set('Type a latitude from -90 to 90 and a longitude from -180 to 180.');
      return;
    }
    this.error.set('');
    this.moveTo(lat, lon, Math.max(this.zoom(), PIN_ZOOM));
  }

  async findTown() {
    const query = this.townQuery().trim();
    if (!query) {
      this.error.set('Type a nearby town or village.');
      return;
    }
    await this.working(async () => {
      const { candidates } = await this.api.lookupPlace(query, 'area');
      const [first] = candidates;
      if (first) this.moveTo(first.latitude, first.longitude, PIN_ZOOM);
    }, 'That place could not be found');
  }

  useMyLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.error.set('This browser cannot share its location. Find a nearby town instead.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.busy.set(false);
        this.moveTo(position.coords.latitude, position.coords.longitude, 17);
      },
      () => {
        this.busy.set(false);
        this.error.set('Your location could not be read. Find a nearby town instead.');
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async usePin() {
    if (this.zoom() < PIN_ZOOM) {
      this.error.set('Zoom in until you can see your garden, then pin it.');
      return;
    }
    await this.working(async () => {
      this.picked.emit(await this.api.pinPlace(this.latitude(), this.longitude()));
    }, 'Could not pin that spot');
  }

  private async working(work: () => Promise<void>, fallback: string) {
    this.error.set('');
    this.busy.set(true);
    try {
      await work();
    } catch (err) {
      this.error.set(errorMessage(err, fallback));
    } finally {
      this.busy.set(false);
    }
  }

  private moveTo(latitude: number, longitude: number, zoom: number) {
    this.centre(latitude, longitude, zoom);
    this.map?.setView([latitude, longitude], zoom);
  }

  private centre(latitude: number, longitude: number, zoom: number) {
    this.latitude.set(Number(latitude.toFixed(DECIMALS)));
    this.longitude.set(Number(longitude.toFixed(DECIMALS)));
    this.zoom.set(zoom);
  }
}

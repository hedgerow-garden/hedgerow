import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  GardenPestDto,
  GardenPestInputDto,
  PestLookupItemDto,
  PestSightingCreateDto,
  PestSightingDto,
  PestSightingPatchDto,
  PlantPestDto,
} from '@hedgerow/shared-types';

const API = '/api';

/**
 * Pest sightings and a property's own pests (ADR 0051). Online only: nothing
 * here is cached or queued, so a caller says so when the member is offline.
 */
@Injectable({ providedIn: 'root' })
export class PestSightingsApiService {
  private readonly http = inject(HttpClient);

  /** The pests a sighting can name; with a bed, those of its crops first. */
  lookup(gardenId: string, bedId?: string): Promise<PestLookupItemDto[]> {
    return this.get(`${base(gardenId)}/pests`, bedId);
  }

  /** A catalog pest's controls, with guidance for the property's country and zone. */
  guidance(gardenId: string, pestId: string): Promise<PlantPestDto> {
    return this.get(`${base(gardenId)}/pests/${encodeURIComponent(pestId)}`);
  }

  /** The property's sightings, newest first; with a bed, that bed's only. */
  sightings(gardenId: string, bedId?: string): Promise<PestSightingDto[]> {
    return this.get(`${base(gardenId)}/pest-sightings`, bedId);
  }

  record(gardenId: string, sighting: PestSightingCreateDto): Promise<PestSightingDto> {
    return firstValueFrom(
      this.http.post<PestSightingDto>(`${base(gardenId)}/pest-sightings`, sighting, {
        withCredentials: true,
      }),
    );
  }

  change(gardenId: string, id: string, patch: PestSightingPatchDto): Promise<PestSightingDto> {
    return firstValueFrom(
      this.http.patch<PestSightingDto>(`${base(gardenId)}/pest-sightings/${id}`, patch, {
        withCredentials: true,
      }),
    );
  }

  async remove(gardenId: string, id: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${base(gardenId)}/pest-sightings/${id}`, { withCredentials: true }),
    );
  }

  /** Adds one of the property's own pests, for something the catalog lacks. */
  addPest(gardenId: string, pest: GardenPestInputDto): Promise<GardenPestDto> {
    return firstValueFrom(
      this.http.post<GardenPestDto>(`${base(gardenId)}/own-pests`, pest, { withCredentials: true }),
    );
  }

  private get<T>(url: string, bedId?: string): Promise<T> {
    const params = bedId ? new HttpParams().set('bedId', bedId) : undefined;
    return firstValueFrom(this.http.get<T>(url, { params, withCredentials: true }));
  }
}

function base(gardenId: string): string {
  return `${API}/gardens/${gardenId}`;
}

import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  GardenVarietiesDto,
  GardenVarietyCreateDto,
  GardenVarietyDto,
  GardenVarietyPatchDto,
} from '@hedgerow/shared-types';

/** A property's own varieties (#308). Online only, as the page says when there is no connection. */
@Injectable({ providedIn: 'root' })
export class VarietiesApiService {
  private readonly http = inject(HttpClient);
  private readonly options = { withCredentials: true };

  private url(gardenId: string, varietyId?: string) {
    return `/api/gardens/${gardenId}/varieties${varietyId ? `/${varietyId}` : ''}`;
  }

  list(gardenId: string) {
    return firstValueFrom(this.http.get<GardenVarietiesDto>(this.url(gardenId), this.options));
  }

  add(gardenId: string, body: GardenVarietyCreateDto) {
    return firstValueFrom(this.http.post<GardenVarietyDto>(this.url(gardenId), body, this.options));
  }

  change(gardenId: string, varietyId: string, body: GardenVarietyPatchDto) {
    return firstValueFrom(
      this.http.patch<GardenVarietyDto>(this.url(gardenId, varietyId), body, this.options),
    );
  }

  async remove(gardenId: string, varietyId: string): Promise<void> {
    await firstValueFrom(this.http.delete(this.url(gardenId, varietyId), this.options));
  }
}

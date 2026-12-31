import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  SeedPacketCreateDto,
  SeedPacketDto,
  SeedPacketPatchDto,
  SeedPacketsDto,
} from '@hedgerow/shared-types';
import { localIso } from '@hedgerow/web-shared-util';

const API = '/api';

/**
 * A property's seed packets (#307). Online only, as the page says when there
 * is no connection. Each call sends the member's today, so "sow this week"
 * and viability are worked out for their own day.
 */
@Injectable({ providedIn: 'root' })
export class SeedPacketsApiService {
  private readonly http = inject(HttpClient);

  private url(gardenId: string, packetId?: string) {
    return `${API}/gardens/${gardenId}/seed-packets${packetId ? `/${packetId}` : ''}`;
  }

  private options() {
    return { params: { asOf: localIso() }, withCredentials: true };
  }

  list(gardenId: string) {
    return firstValueFrom(this.http.get<SeedPacketsDto>(this.url(gardenId), this.options()));
  }

  add(gardenId: string, body: SeedPacketCreateDto) {
    return firstValueFrom(this.http.post<SeedPacketDto>(this.url(gardenId), body, this.options()));
  }

  change(gardenId: string, packetId: string, body: SeedPacketPatchDto) {
    return firstValueFrom(
      this.http.patch<SeedPacketDto>(this.url(gardenId, packetId), body, this.options()),
    );
  }

  async remove(gardenId: string, packetId: string): Promise<void> {
    await firstValueFrom(this.http.delete(this.url(gardenId, packetId), { withCredentials: true }));
  }
}

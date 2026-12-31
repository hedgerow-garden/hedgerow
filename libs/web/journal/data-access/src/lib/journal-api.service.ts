import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  JournalDto,
  JournalEntryCreateDto,
  JournalEntryDto,
  JournalEntryPatchDto,
} from '@hedgerow/shared-types';

const API = '/api';

/**
 * A property's journal (ADR 0063). Online only: a photo is too large to queue
 * on the device, and the page says so when there is no connection.
 */
@Injectable({ providedIn: 'root' })
export class JournalApiService {
  private readonly http = inject(HttpClient);

  /** A page of the journal; `before` (from `olderBefore`) asks for the next, older one. */
  list(gardenId: string, filter: { bedId?: string; plantingId?: string; before?: string } = {}) {
    return firstValueFrom(
      this.http.get<JournalDto>(`${API}/gardens/${gardenId}/journal`, {
        params: { ...filter },
        withCredentials: true,
      }),
    );
  }

  write(gardenId: string, body: JournalEntryCreateDto) {
    return firstValueFrom(
      this.http.post<JournalEntryDto>(`${API}/gardens/${gardenId}/journal`, body, {
        withCredentials: true,
      }),
    );
  }

  change(gardenId: string, entryId: string, body: JournalEntryPatchDto) {
    return firstValueFrom(
      this.http.patch<JournalEntryDto>(`${API}/gardens/${gardenId}/journal/${entryId}`, body, {
        withCredentials: true,
      }),
    );
  }

  async remove(gardenId: string, entryId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${API}/gardens/${gardenId}/journal/${entryId}`, {
        withCredentials: true,
      }),
    );
  }

  /** Adds one photo, already shrunk ({@link shrinkPhoto}), to an entry. */
  addPhoto(gardenId: string, entryId: string, photo: Blob) {
    const form = new FormData();
    form.append('photo', photo, 'photo.jpg');
    return firstValueFrom(
      this.http.post<JournalEntryDto>(
        `${API}/gardens/${gardenId}/journal/${entryId}/photos`,
        form,
        { withCredentials: true },
      ),
    );
  }

  async removePhoto(gardenId: string, photoId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${API}/gardens/${gardenId}/journal/photos/${photoId}`, {
        withCredentials: true,
      }),
    );
  }

  /** Where a photo's bytes are, for an `<img>`; the session cookie goes with it. */
  photoUrl(gardenId: string, photoId: string): string {
    return `${API}/gardens/${gardenId}/journal/photos/${photoId}`;
  }
}

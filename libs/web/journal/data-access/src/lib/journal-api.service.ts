import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  JournalDto,
  JournalEntryCreateDto,
  JournalEntryDto,
  JournalEntryPatchDto,
} from '@hedgerow/shared-types';
import { apiMessage } from '@hedgerow/web-shared-data-access';
import { JournalOfflineQueue, type QueuedNote } from './journal-offline.queue';

const API = '/api';

/**
 * Whether the server refused a request for good: a 4xx other than an expired
 * session or a "try again later", which sending again cannot change.
 */
function isRefusal(err: unknown): err is HttpErrorResponse {
  return (
    err instanceof HttpErrorResponse &&
    err.status >= 400 &&
    err.status < 500 &&
    ![401, 408, 429].includes(err.status)
  );
}

/**
 * A property's journal (ADR 0063). A note written with no connection waits
 * on the device and is sent later (#542); reading, changes, and photos need
 * a connection, as a photo is too large to keep waiting on the device.
 */
@Injectable({ providedIn: 'root' })
export class JournalApiService {
  private readonly http = inject(HttpClient);
  private readonly queue = inject(JournalOfflineQueue);

  /** A page of the journal; `before` (from `olderBefore`) asks for the next, older one. */
  list(gardenId: string, filter: { bedId?: string; plantingId?: string; before?: string } = {}) {
    return firstValueFrom(
      this.http.get<JournalDto>(`${API}/gardens/${gardenId}/journal`, {
        params: { ...filter },
        withCredentials: true,
      }),
    );
  }

  /**
   * Writes an entry. When the server cannot be reached, the note waits on
   * this device ({@link pending}) until {@link send} sends it.
   *
   * @param names - The bed's and planting's names, shown while the note waits.
   * @returns The entry; `null` when the note is waiting on the device.
   * @throws The server's refusal, such as a planting that is gone.
   */
  async write(
    gardenId: string,
    body: JournalEntryCreateDto,
    names: Pick<QueuedNote, 'bedName' | 'plantingName'> = { bedName: null, plantingName: null },
  ): Promise<JournalEntryDto | null> {
    const note: QueuedNote = {
      gardenId,
      body: { ...body, id: body.id ?? crypto.randomUUID() },
      ...names,
      queuedAt: Date.now(),
    };
    try {
      return await this.post(gardenId, note.body);
    } catch (err) {
      if (isRefusal(err)) throw err;
      await this.queue.put(note);
      return null;
    }
  }

  /** The property's notes waiting on this device, oldest first. */
  pending(gardenId: string): Promise<QueuedNote[]> {
    return this.queue.listForGarden(gardenId);
  }

  /** Forgets a waiting note without sending it. */
  discard(noteId: string): Promise<void> {
    return this.queue.delete(noteId);
  }

  /**
   * Sends the property's waiting notes, oldest first. A refused note stays,
   * with the server's reason, until it is discarded; when the server cannot
   * be reached, the rest wait for the next try.
   *
   * @returns How many notes were sent.
   */
  async send(gardenId: string): Promise<number> {
    let sent = 0;
    for (const note of await this.queue.listForGarden(gardenId)) {
      if (note.failedMessage) continue;
      try {
        await this.post(gardenId, note.body);
        await this.queue.delete(note.body.id);
        sent += 1;
      } catch (err) {
        if (!isRefusal(err)) break;
        await this.queue.put({ ...note, failedMessage: apiMessage(err) ?? 'The note was refused' });
      }
    }
    return sent;
  }

  private post(gardenId: string, body: JournalEntryCreateDto) {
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

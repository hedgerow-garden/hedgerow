import { Injectable } from '@angular/core';
import type { DBSchema } from 'idb';
import type { JournalEntryCreateDto } from '@hedgerow/shared-types';
import { deviceStore } from '@hedgerow/web-shared-data-access';

/** A journal note written with no connection, waiting on this device to be sent (#542). */
export interface QueuedNote {
  gardenId: string;
  /** What is sent; its `id`, chosen on the device, keeps a note sent twice to one entry. */
  body: JournalEntryCreateDto & { id: string };
  /** The bed's and planting's names when it was written, to show it while it waits. */
  bedName: string | null;
  plantingName: string | null;
  queuedAt: number;
  /** The server's reason for refusing it; a refused note waits until it is discarded. */
  failedMessage?: string;
}

interface QueueDb extends DBSchema {
  pending: { key: string; value: QueuedNote };
}

/** The journal notes waiting on this device, kept in IndexedDB by their id. */
@Injectable({ providedIn: 'root' })
export class JournalOfflineQueue {
  private readonly store = deviceStore<QueueDb>('og-journal-queue', 1, (db) => {
    db.createObjectStore('pending', { keyPath: 'body.id' });
  });

  async put(note: QueuedNote) {
    await (await this.store.db()).put('pending', note);
  }

  async delete(id: string) {
    await (await this.store.db()).delete('pending', id);
  }

  /** A property's waiting notes, oldest first, as they are sent. */
  async listForGarden(gardenId: string): Promise<QueuedNote[]> {
    return (await (await this.store.db()).getAll('pending'))
      .filter((note) => note.gardenId === gardenId)
      .sort((a, b) => a.queuedAt - b.queuedAt);
  }
}

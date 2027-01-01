import { describe, expect, it } from 'vitest';
import { JournalOfflineQueue, type QueuedNote } from './journal-offline.queue';

/** A queue over one object store kept in memory by its key path, `body.id`: no IndexedDB here. */
function memoryQueue() {
  const rows = new Map<string, QueuedNote>();
  const db = {
    put: async (_store: string, note: QueuedNote) => void rows.set(note.body.id, note),
    delete: async (_store: string, id: string) => void rows.delete(id),
    getAll: async () => [...rows.values()],
  };
  const queue = new JournalOfflineQueue();
  Object.assign(queue, { store: { db: async () => db } });
  return queue;
}

const note = (id: string, gardenId: string, queuedAt: number): QueuedNote => ({
  gardenId,
  body: { id, writtenOn: '2026-06-03', note: id },
  bedName: null,
  plantingName: null,
  queuedAt,
});

describe('JournalOfflineQueue', () => {
  it("lists a property's notes oldest first, and forgets one deleted", async () => {
    const queue = memoryQueue();
    await queue.put(note('later', 'g1', 2));
    await queue.put(note('earlier', 'g1', 1));
    await queue.put(note('elsewhere', 'g2', 0));
    expect((await queue.listForGarden('g1')).map((n) => n.body.id)).toEqual(['earlier', 'later']);
    await queue.delete('earlier');
    expect((await queue.listForGarden('g1')).map((n) => n.body.id)).toEqual(['later']);
  });
});

import { Injectable } from '@angular/core';
import type { DBSchema } from 'idb';
import type {
  BedCreateDto,
  BedPatchDto,
  NamedBedDto,
  PlantingCreateDto,
  PlantingDto,
  PlantingListDto,
  PlantingPatchDto,
} from '@hedgerow/shared-types';
import { deviceStore } from '@hedgerow/web-shared-data-access';

export type QueueOp = 'create' | 'update' | 'delete';

export interface PlantingPreview {
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: PlantingDto['plantType'];
  status?: PlantingDto['status'];
}

export interface QueueItem {
  key: string;
  kind: 'planting' | 'bed';
  gardenId: string;
  op: QueueOp;
  body?: PlantingCreateDto | PlantingPatchDto | BedCreateDto | BedPatchDto;
  preview?: PlantingPreview;
  clientMutationId: string;
  updatedAt: number;
  failedMessage?: string;
}

interface QueueDb extends DBSchema {
  pending: {
    key: string;
    value: QueueItem;
  };
}

export type ClientPlanting = PlantingDto & { sync?: 'pending' | 'failed'; syncMessage?: string };
export type ClientBed = NamedBedDto & { sync?: 'pending' | 'failed'; syncMessage?: string };
export type ClientPlantingList = Omit<PlantingListDto, 'plantings' | 'beds'> & {
  plantings: ClientPlanting[];
  beds: ClientBed[];
};

@Injectable({ providedIn: 'root' })
export class PlantingsOfflineQueue {
  private readonly store = deviceStore<QueueDb>('og-plantings-queue', 1, (db) => {
    db.createObjectStore('pending', { keyPath: 'key' });
  });

  private db() {
    return this.store.db();
  }

  entityKey(kind: 'planting' | 'bed', id: string) {
    return `${kind}:${id}`;
  }

  /** The planting's or bed's id in a queued change's key. */
  entityId(item: QueueItem): string {
    return entityIdOf(item);
  }

  /** Queues a change, given the planting's or bed's {@link entityKey}; see {@link queuedChange}. */
  async put(item: QueueItem) {
    const db = await this.db();
    const change = queuedChange(
      item,
      await db.get('pending', item.key),
      await db.get('pending', editKeyOf(item.key)),
    );
    for (const key of change.remove) await db.delete('pending', key);
    if (change.put) await db.put('pending', change.put);
  }

  async markFailed(key: string, message: string) {
    const db = await this.db();
    const existing = await db.get('pending', key);
    if (!existing) return;
    await db.put('pending', { ...existing, failedMessage: message });
  }

  async delete(key: string) {
    const db = await this.db();
    await db.delete('pending', key);
  }

  async listForGarden(gardenId: string): Promise<QueueItem[]> {
    const db = await this.db();
    return (await db.getAll('pending'))
      .filter((item) => item.gardenId === gardenId)
      .sort((a, b) => a.updatedAt - b.updatedAt);
  }

  async dropGarden(gardenId: string) {
    const db = await this.db();
    const all = await db.getAll('pending');
    for (const item of all) {
      if (item.gardenId === gardenId) await db.delete('pending', item.key);
    }
  }

  /** The server's list with this device's unsent changes laid over it, each marked pending or failed. */
  overlay(list: PlantingListDto, pending: QueueItem[]): ClientPlantingList {
    const plantings = new Map<string, ClientPlanting>(list.plantings.map((p) => [p.id, { ...p }]));
    const beds = new Map<string, ClientBed>(list.beds.map((b) => [b.id, { ...b }]));
    for (const item of pending) {
      if (item.kind === 'planting') overlayPlanting(plantings, item);
      else overlayBed(beds, plantings, item);
    }
    return {
      ...list,
      beds: [...beds.values()],
      plantings: [...plantings.values()].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
      ),
    };
  }
}

/** The key a planting's or bed's queued edit is kept under, beside its create or delete. */
export function editKeyOf(entityKey: string): string {
  return `${entityKey}:edit`;
}

/**
 * What queuing a change writes, given what is already queued for the same
 * planting or bed. A create or delete is kept under the entity key, an edit
 * under {@link editKeyOf} beside it. So an edit of something made offline is
 * sent after the create rather than in its place, and in the order it was
 * made (#586). A second edit merges into the first. A delete drops a queued
 * edit, and a delete of something made offline drops its create: there is
 * nothing to send.
 *
 * @param existing - The change queued under the entity key, if any.
 * @param edit - The edit queued under its own key, if any.
 * @returns The row to write, or `null`, and the keys to delete first.
 */
export function queuedChange(
  item: QueueItem,
  existing: QueueItem | undefined,
  edit: QueueItem | undefined,
): { put: QueueItem | null; remove: string[] } {
  const editKey = editKeyOf(item.key);
  if (item.op === 'update') {
    // An edit queued by an older version sits under the entity key.
    const legacy = existing?.op === 'update' ? existing : undefined;
    const body = { ...legacy?.body, ...edit?.body, ...item.body } as QueueItem['body'];
    return {
      put: { ...item, key: editKey, body, failedMessage: undefined },
      remove: legacy ? [item.key] : [],
    };
  }
  if (item.op === 'delete' && existing?.op === 'create' && existing.kind === item.kind) {
    return { put: null, remove: [item.key, editKey] };
  }
  return {
    put: { ...item, failedMessage: undefined },
    remove: item.op === 'delete' ? [editKey] : [],
  };
}

/** The id in a key: `kind:id`, or `kind:id:edit` for an edit. */
function entityIdOf(item: QueueItem): string {
  return item.key.split(':')[1] ?? '';
}

/** How a queued change shows: pending, or failed with the server's message. */
function syncOf(item: QueueItem): Pick<ClientPlanting, 'sync' | 'syncMessage'> {
  return { sync: item.failedMessage ? 'failed' : 'pending', syncMessage: item.failedMessage };
}

/** A queued planting change applied to the list. */
function overlayPlanting(plantings: Map<string, ClientPlanting>, item: QueueItem) {
  const id = entityIdOf(item);
  if (item.op === 'delete') {
    plantings.delete(id);
    return;
  }
  if (item.op === 'create' && item.body && 'plantId' in item.body) {
    plantings.set(id, createdPlanting(id, item, item.body as PlantingCreateDto, plantings.get(id)));
    return;
  }
  const current = plantings.get(id);
  // An update may carry a plantId too: a move to a retired plant's replacement.
  if (current && item.op === 'update' && item.body && !('name' in item.body)) {
    plantings.set(id, patchedPlanting(current, item.body, item));
  }
}

/** A planting made on this device, filled from what the list or its preview knows. */
function createdPlanting(
  id: string,
  item: QueueItem,
  body: PlantingCreateDto,
  existing: ClientPlanting | undefined,
): ClientPlanting {
  const preview = item.preview;
  return {
    id,
    plantId: body.plantId,
    commonName: existing?.commonName ?? preview?.commonName ?? 'Pending planting',
    species: existing?.species ?? preview?.species ?? '',
    cultivar: existing?.cultivar ?? preview?.cultivar ?? null,
    plantType: existing?.plantType ?? preview?.plantType ?? 'vegetable',
    status: existing?.status ?? preview?.status ?? 'active',
    plannedOn: body.plannedOn ?? existing?.plannedOn ?? null,
    plantedOn: body.plantedOn ?? existing?.plantedOn ?? null,
    harvestedOn: body.harvestedOn ?? existing?.harvestedOn ?? null,
    bedId: body.bedId ?? existing?.bedId ?? null,
    startMethod: body.startMethod ?? existing?.startMethod ?? 'direct_seed',
    indoorStartedOn: body.indoorStartedOn ?? existing?.indoorStartedOn ?? null,
    createdAt: existing?.createdAt ?? new Date(item.updatedAt).toISOString(),
    updatedAt: new Date(item.updatedAt).toISOString(),
    ...syncOf(item),
  };
}

/** Fields a patch may clear with `null`; leaving one out keeps the current value. */
const NULLABLE_PATCH_FIELDS = [
  'plannedOn',
  'plantedOn',
  'harvestedOn',
  'bedId',
  'note',
  'photo',
] as const satisfies readonly (keyof PlantingPatchDto & keyof ClientPlanting)[];

/** A planting with a queued patch applied. */
function patchedPlanting(
  current: ClientPlanting,
  patch: PlantingPatchDto,
  item: QueueItem,
): ClientPlanting {
  const next: ClientPlanting = {
    ...current,
    plantId: patch.plantId ?? current.plantId,
    life: patch.life ?? current.life,
    ...syncOf(item),
  };
  for (const field of NULLABLE_PATCH_FIELDS) {
    if (patch[field] !== undefined) Object.assign(next, { [field]: patch[field] });
  }
  return next;
}

/** A queued bed change applied: a deleted bed takes its plantings out of it. */
function overlayBed(
  beds: Map<string, ClientBed>,
  plantings: Map<string, ClientPlanting>,
  item: QueueItem,
) {
  const id = entityIdOf(item);
  if (item.op === 'delete') {
    beds.delete(id);
    for (const planting of plantings.values()) {
      if (planting.bedId === id) planting.bedId = null;
    }
    return;
  }
  beds.set(id, {
    id,
    name: item.body && 'name' in item.body ? String(item.body.name) : 'Bed',
    createdAt: beds.get(id)?.createdAt ?? new Date(item.updatedAt).toISOString(),
    updatedAt: new Date(item.updatedAt).toISOString(),
    ...syncOf(item),
  });
}

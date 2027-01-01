import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { DoneTaskListDto, ReminderListDto, ReminderMutationDto } from '@hedgerow/shared-types';
import { apiMessage, AuthApiService, UserFacingError } from '@hedgerow/web-shared-data-access';
import { localIso } from '@hedgerow/web-shared-util';
import { GardenRemindersCacheService } from './garden-reminders-cache.service';
import {
  RemindersOfflineQueue,
  type ClientReminderList,
  type ReminderQueueAction,
} from './reminders-offline.queue';

const API = '/api';

export class RemindersColdOfflineError extends UserFacingError {
  constructor() {
    super('Connect to load reminders for the first time.');
    this.name = 'RemindersColdOfflineError';
  }
}

@Injectable({ providedIn: 'root' })
export class RemindersApiService {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(GardenRemindersCacheService);
  private readonly queue = inject(RemindersOfflineQueue);
  private readonly auth = inject(AuthApiService);

  localTodayAsOf(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  async list(gardenId: string): Promise<ClientReminderList | null> {
    const userId = this.userId();
    await this.drainQuietly(gardenId);
    try {
      const list = await this.fetchList(gardenId);
      if (userId) await this.cache.save(userId, list);
      const pending = userId ? await this.queue.listForGarden(gardenId) : [];
      return this.queue.overlay(list, pending);
    } catch (err) {
      return this.listAfterFailure(userId, gardenId, err);
    }
  }

  /** Sends queued chores first when online; a refused one stays marked failed. */
  private async drainQuietly(gardenId: string) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      await this.drain(gardenId);
    } catch {
      /* failed items remain marked */
    }
  }

  /**
   * After a failed fetch: a property that is gone is forgotten (`null`);
   * otherwise the kept list with queued chores, or, offline with nothing
   * kept, {@link RemindersColdOfflineError}.
   */
  private async listAfterFailure(
    userId: string | null,
    gardenId: string,
    err: unknown,
  ): Promise<ClientReminderList | null> {
    if (isNotFound(err)) {
      await this.forget(gardenId);
      return null;
    }
    const cached = userId ? await this.cache.get(userId, gardenId) : null;
    if (cached) return this.queue.overlay(cached, await this.queue.listForGarden(gardenId));
    if (isOfflineFetch(err)) throw new RemindersColdOfflineError();
    throw err;
  }

  /** Drops this device's copy of a property that is gone, and its queued chores. */
  private async forget(gardenId: string) {
    const userId = this.userId();
    if (!userId) return;
    await this.cache.delete(userId, gardenId);
    await this.queue.dropGarden(gardenId);
  }

  async complete(
    gardenId: string,
    body: ReminderMutationDto,
    intervalDays: number | null,
  ): Promise<ClientReminderList | null> {
    // A done Sow task marks the planting planted on the member's today (ADR 0040).
    return this.mutate(
      gardenId,
      { ...body, doneOn: body.doneOn ?? localIso() },
      'complete',
      intervalDays,
    );
  }

  async undo(gardenId: string, body: ReminderMutationDto): Promise<void> {
    await firstValueFrom(
      this.http.post(`${API}/gardens/${gardenId}/reminders/undo`, body, {
        withCredentials: true,
        responseType: 'text',
      }),
    );
  }

  /**
   * Marks a pest not a problem at this property, or names it again
   * (`restore`), then reloads the list (ADR 0047). Needs a connection.
   */
  async ignorePest(
    gardenId: string,
    pestId: string,
    restore = false,
  ): Promise<ClientReminderList | null> {
    const action = restore ? 'restore-pest' : 'ignore-pest';
    await firstValueFrom(
      this.http.post(
        `${API}/gardens/${gardenId}/reminders/${action}`,
        { pestId },
        { withCredentials: true, responseType: 'text' },
      ),
    );
    return this.list(gardenId);
  }

  /** Tasks done in the last 30 days, and by whom (ADR 0062). Needs a connection. */
  async recentlyDone(gardenId: string): Promise<DoneTaskListDto> {
    return firstValueFrom(
      this.http.get<DoneTaskListDto>(`${API}/gardens/${gardenId}/reminders/done`, {
        params: { asOf: this.localTodayAsOf() },
        withCredentials: true,
      }),
    );
  }

  /**
   * Chooses who looks after a bed, or `null` for the whole household, then
   * reloads the list (ADR 0062). Needs a connection.
   */
  async assignBed(
    gardenId: string,
    bedId: string,
    userId: string | null,
  ): Promise<ClientReminderList | null> {
    await firstValueFrom(
      this.http.put(
        `${API}/gardens/${gardenId}/beds/${bedId}/assignee`,
        { userId },
        { withCredentials: true, responseType: 'text' },
      ),
    );
    return this.list(gardenId);
  }

  async dismiss(
    gardenId: string,
    body: ReminderMutationDto,
    intervalDays: number | null,
  ): Promise<ClientReminderList | null> {
    return this.mutate(gardenId, body, 'dismiss', intervalDays);
  }

  private async mutate(
    gardenId: string,
    body: ReminderMutationDto,
    action: ReminderQueueAction,
    intervalDays: number | null,
  ): Promise<ClientReminderList | null> {
    const path =
      action === 'complete'
        ? `${API}/gardens/${gardenId}/reminders/complete`
        : `${API}/gardens/${gardenId}/reminders/dismiss`;

    try {
      await firstValueFrom(
        this.http.post(path, body, {
          withCredentials: true,
          responseType: 'text',
        }),
      );
      await this.queue.delete(this.queue.itemKey(body.plantingId, body.kind, body.dueOn));
    } catch (err) {
      if (isNotFound(err)) {
        await this.forget(gardenId);
        return null;
      }
      this.rethrowClientError(err);
      await this.enqueue(gardenId, body, action, intervalDays);
      return this.list(gardenId);
    }
    // Outside the try: a failed re-list after a saved write must not queue it again.
    return this.list(gardenId);
  }

  private async fetchList(gardenId: string): Promise<ReminderListDto> {
    const asOf = this.localTodayAsOf();
    return firstValueFrom(
      this.http.get<ReminderListDto>(`${API}/gardens/${gardenId}/reminders`, {
        params: { asOf },
        withCredentials: true,
      }),
    );
  }

  private async enqueue(
    gardenId: string,
    body: ReminderMutationDto,
    action: ReminderQueueAction,
    intervalDays: number | null,
  ) {
    const key = this.queue.itemKey(body.plantingId, body.kind, body.dueOn);
    await this.queue.put({
      key,
      gardenId,
      plantingId: body.plantingId,
      kind: body.kind,
      dueOn: body.dueOn,
      action,
      intervalDays,
      updatedAt: Date.now(),
    });
  }

  private async drain(gardenId: string) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const pending = await this.queue.listForGarden(gardenId);
    for (const item of pending) {
      if (item.failedMessage) continue;
      try {
        await firstValueFrom(
          this.http.post(
            `${API}/gardens/${gardenId}/reminders/${item.action === 'complete' ? 'complete' : 'dismiss'}`,
            { plantingId: item.plantingId, kind: item.kind, dueOn: item.dueOn },
            { withCredentials: true, responseType: 'text' },
          ),
        );
        await this.queue.delete(item.key);
      } catch (err) {
        if (isGardenGone(err)) {
          await this.forget(gardenId);
          return;
        }
        if (isClientError(err)) {
          await this.queue.markFailed(item.key, apiMessage(err) ?? 'Sync failed');
        }
      }
    }
  }

  private userId(): string | null {
    return this.auth.currentUserId();
  }

  private rethrowClientError(err: unknown): void {
    if (err instanceof HttpErrorResponse && err.status >= 400 && err.status < 500) {
      throw err;
    }
  }
}

function isNotFound(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 404;
}

function isGardenGone(err: unknown): boolean {
  return isNotFound(err) && apiMessage(err) === 'Garden not found';
}

function isClientError(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status >= 400 && err.status < 500;
}

function isOfflineFetch(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return err instanceof HttpErrorResponse && (err.status === 0 || err.status >= 502);
}

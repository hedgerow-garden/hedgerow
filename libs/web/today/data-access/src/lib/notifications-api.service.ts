import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { NotificationSettingsDto, PushSubscriptionDto } from '@hedgerow/shared-types';
import { firstValueFrom } from 'rxjs';

const API = '/api/notifications';

/** The signed-in member's reminder settings. */
@Injectable({ providedIn: 'root' })
export class NotificationsApiService {
  private readonly http = inject(HttpClient);

  settings(): Promise<NotificationSettingsDto> {
    return firstValueFrom(this.http.get<NotificationSettingsDto>(API, { withCredentials: true }));
  }

  async subscribe(subscription: PushSubscriptionDto): Promise<void> {
    await firstValueFrom(this.http.put(`${API}/push`, subscription, { withCredentials: true }));
  }

  async unsubscribe(endpoint: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${API}/push`, { body: { endpoint }, withCredentials: true }),
    );
  }

  async setEmailDigest(enabled: boolean): Promise<void> {
    await firstValueFrom(this.http.put(`${API}/email`, { enabled }, { withCredentials: true }));
  }

  /** When reminders go out: the reminder hour of this zone's day. */
  async setTimeZone(timeZone: string): Promise<void> {
    await firstValueFrom(
      this.http.put(`${API}/time-zone`, { timeZone }, { withCredentials: true }),
    );
  }
}

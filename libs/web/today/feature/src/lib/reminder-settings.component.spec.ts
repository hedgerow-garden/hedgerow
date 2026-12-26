import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import type { NotificationSettingsDto } from '@hedgerow/shared-types';
import { NEVER } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { NotificationsApiService } from '@hedgerow/web-today-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { ReminderSettings } from './reminder-settings';

const settings = (over: Partial<NotificationSettingsDto> = {}): NotificationSettingsDto => ({
  pushAvailable: false,
  vapidPublicKey: null,
  emailAvailable: false,
  emailDigest: false,
  pushDevices: 0,
  reminderHour: 7,
  timeZone: 'Europe/London',
  ...over,
});

async function render(
  mine: NotificationSettingsDto,
  setTimeZone: (zone: string) => Promise<void> = async () => undefined,
) {
  const saved: string[] = [];
  TestBed.configureTestingModule({
    providers: [
      {
        provide: NotificationsApiService,
        useValue: {
          settings: async () => mine,
          setTimeZone: async (zone: string) => {
            saved.push(zone);
            await setTimeZone(zone);
          },
        },
      },
      { provide: SwPush, useValue: { isEnabled: false, subscription: NEVER } },
    ],
  });
  const fixture = TestBed.createComponent(ReminderSettings);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const select = () => el.querySelector<HTMLSelectElement>('select[name="timeZone"]')!;
  return { fixture, el, select, saved };
}

describe('ReminderSettings time zone', () => {
  it('shows the member’s time zone and the hour reminders go out in it', async () => {
    const view = await render(settings());
    expect(view.select().value).toBe('Europe/London');
    expect(view.el.textContent).toContain('from 07:00 in your time zone');
    expect(view.saved).toEqual([]);
  });

  it('fills in this browser’s time zone for a member who has none', async () => {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const view = await render(settings({ timeZone: null }));
    await settled(view.fixture);
    expect(view.saved).toEqual([browser]);
    expect(view.select().value).toBe(browser);
  });

  it('saves a time zone the member picks', async () => {
    const view = await render(settings());
    view.select().value = 'Pacific/Auckland';
    view.select().dispatchEvent(new Event('change'));
    await settled(view.fixture);
    expect(view.saved).toEqual(['Pacific/Auckland']);
    expect(view.select().value).toBe('Pacific/Auckland');
  });

  it('says so when the time zone cannot be saved', async () => {
    const view = await render(settings(), async () => {
      throw new Error('offline');
    });
    view.select().value = 'Pacific/Auckland';
    view.select().dispatchEvent(new Event('change'));
    await settled(view.fixture);
    expect(view.el.querySelector('.error')?.textContent).toContain(
      'Could not save the reminder setting',
    );
  });

  it('sends a picked time zone to the API', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SwPush, useValue: { isEnabled: false, subscription: NEVER } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReminderSettings);
    fixture.autoDetectChanges();
    http.expectOne('/api/notifications').flush(settings());
    await settled(fixture);
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      'select[name="timeZone"]',
    )!;
    select.value = 'Pacific/Auckland';
    select.dispatchEvent(new Event('change'));
    const put = http.expectOne('/api/notifications/time-zone');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ timeZone: 'Pacific/Auckland' });
    put.flush(null);
    await settled(fixture);
    expect(select.value).toBe('Pacific/Auckland');
    http.verify();
  });
});

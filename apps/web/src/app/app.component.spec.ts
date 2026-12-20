import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { OpenPlanner, type PlannerDraftService } from '@hedgerow/web-planner-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { AppComponent } from './app.component';

/** The planner's draft as the shell reads it: whether it has unsaved edits. */
function fakePlanner(unsaved: boolean) {
  return {
    dirty: signal(unsaved),
    unsaved: signal(unsaved),
    draft: signal(null),
    discard: vi.fn(),
  };
}

async function render(options: { signedIn?: boolean; url?: string } = {}) {
  const auth = {
    isAuthenticated: () => options.signedIn ?? true,
    isAdmin: () => false,
    units: signal<'imperial' | 'metric'>('imperial'),
    setUnits: vi.fn(async () => {
      throw new Error('offline');
    }),
    logout: vi.fn(async () => undefined),
  };
  const gardens = { detail: vi.fn(async () => ({ name: 'Back garden' })) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: '**', children: [] }]),
      { provide: AuthApiService, useValue: auth },
      { provide: GardensApiService, useValue: gardens },
      { provide: SwUpdate, useValue: { isEnabled: false } },
    ],
  });
  const fixture = TestBed.createComponent(AppComponent);
  const router = TestBed.inject(Router);
  await router.navigateByUrl(options.url ?? '/today');
  await settled(fixture);
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, router, auth, gardens, el };
}

function openPlanner(planner: ReturnType<typeof fakePlanner>) {
  TestBed.inject(OpenPlanner).service.set(planner as unknown as PlannerDraftService);
}

describe('AppComponent', () => {
  afterEach(() => vi.restoreAllMocks());

  it('offers only sign-in to someone signed out', async () => {
    const { el } = await render({ signedIn: false });
    expect(el.querySelector('nav[aria-label="Primary"]')).toBeNull();
    expect(el.textContent).toContain('Login');
  });

  it('names the property and shows the Plan tabs on a plan page', async () => {
    const { el, gardens } = await render({ url: '/gardens/g1/plantings' });
    expect(gardens.detail).toHaveBeenCalledWith('g1');
    expect(el.querySelector('.mobile-bar-title')?.textContent).toContain('Back garden');
    expect(el.querySelector('nav[aria-label="Plan"]')).not.toBeNull();
    expect(el.querySelector('nav[aria-label="Calendar"]')).toBeNull();
  });

  it('shows the Calendar tabs on the transplants page', async () => {
    const { el } = await render({ url: '/gardens/g1/transplants' });
    expect(el.querySelector('nav[aria-label="Calendar"]')).not.toBeNull();
    expect(el.querySelector('nav[aria-label="Plan"]')).toBeNull();
  });

  it('keeps an unsaved layout while the member stays on the planner', async () => {
    const { router, fixture } = await render({ url: '/gardens/g1/layout' });
    const planner = fakePlanner(true);
    openPlanner(planner);
    await router.navigateByUrl('/gardens/g1/layout/beds/b1');
    await settled(fixture);
    expect(planner.discard).not.toHaveBeenCalled();
  });

  it('drops an unsaved layout when the member leaves the planner', async () => {
    const { router, fixture } = await render({ url: '/gardens/g1/layout' });
    const planner = fakePlanner(true);
    openPlanner(planner);
    await router.navigateByUrl('/gardens/g1/reminders');
    await settled(fixture);
    expect(planner.discard).toHaveBeenCalled();
  });

  it('stays signed in when the member declines to leave an unsaved layout', async () => {
    const { fixture, auth } = await render({ url: '/gardens/g1/layout' });
    openPlanner(fakePlanner(true));
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await fixture.componentInstance.logout();
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('shows the units still in use when saving new ones fails', async () => {
    const { el, auth, fixture } = await render();
    const select = el.querySelector<HTMLSelectElement>('.sidebar-units select');
    if (!select) throw new Error('no units select');
    select.value = 'metric';
    select.dispatchEvent(new Event('change'));
    await settled(fixture);
    expect(auth.setUnits).toHaveBeenCalledWith('metric');
    expect(select.value).toBe('imperial');
  });
});

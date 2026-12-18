import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarFeedSection } from './calendar-feed.section';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';

const TOKEN = 'a'.repeat(64);

async function render(madeAt: string | null) {
  const api = {
    calendarFeed: vi.fn(async () => ({ madeAt })),
    makeCalendarFeed: vi.fn(async () => ({ token: TOKEN })),
    turnOffCalendarFeed: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({ providers: [{ provide: GardensApiService, useValue: api }] });
  const fixture = TestBed.createComponent(CalendarFeedSection);
  fixture.componentRef.setInput('gardenId', 'g1');
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const button = (name: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
  const click = async (name: string) => {
    button(name)!.click();
    await settled(fixture);
  };
  return { el, api, button, click };
}

describe('CalendarFeedSection (ADR 0055)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('makes a link and shows it once, to copy or open in a calendar app', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const view = await render(null);
    expect(view.button('Turn off')).toBeUndefined();
    await view.click('Make a calendar link');

    expect(view.api.makeCalendarFeed).toHaveBeenCalledWith('g1');
    const url = `${location.origin}/api/calendar.ics?token=${TOKEN}`;
    expect(
      view.el.querySelector<HTMLInputElement>('input[aria-label="Calendar link"]')!.value,
    ).toBe(url);
    expect(view.el.textContent).toContain('It is shown only once.');
    expect(view.el.querySelector('a[href^="webcal:"]')!.getAttribute('href')).toBe(
      url.replace(/^https?:/, 'webcal:'),
    );
    await view.click('Copy link');
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('says when an existing link was made, without showing it, and turns it off', async () => {
    const view = await render('2026-12-01T10:00:00.000Z');
    expect(view.el.querySelector('input')).toBeNull();
    expect(view.el.textContent).toContain('You made a calendar link on Dec 1, 2026.');
    expect(view.el.textContent).toContain('A new link stops the old one.');
    expect(view.button('Make a new link')).toBeDefined();

    await view.click('Turn off');
    expect(view.api.turnOffCalendarFeed).toHaveBeenCalledWith('g1');
    expect(view.button('Make a calendar link')).toBeDefined();
    expect(view.button('Turn off')).toBeUndefined();
  });
});

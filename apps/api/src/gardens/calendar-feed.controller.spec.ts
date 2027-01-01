import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { CalendarFeedController, GardenCalendarFeedController } from './calendar-feed.controller';

/** A controller over a stand-in service: these tests are about HTTP, not feeds. */
function controllers(feed: string | null) {
  const feeds = {
    feed: vi.fn(async () => feed),
    status: vi.fn(async () => ({ madeAt: null })),
    make: vi.fn(async () => 'f'.repeat(64)),
    turnOff: vi.fn(async () => undefined),
  };
  const bundle = { db: {} as never };
  const app = new CalendarFeedController(bundle);
  const settings = new GardenCalendarFeedController(bundle);
  Object.assign(app, { feeds });
  Object.assign(settings, { feeds });
  const set = vi.fn();
  const res = { set } as unknown as Response;
  return { app, settings, feeds, res, set };
}

describe('calendar feed requests (ADR 0055)', () => {
  afterEach(() => vi.useRealTimers());

  it('serves a feed as an uncached calendar, built at the moment of the request', async () => {
    vi.useFakeTimers({ now: new Date('2026-06-03T23:59:00Z') });
    const { app, feeds, res, set } = controllers('BEGIN:VCALENDAR');
    expect(await app.feed('a'.repeat(64), res)).toBe('BEGIN:VCALENDAR');
    expect(feeds.feed).toHaveBeenCalledWith('a'.repeat(64), new Date('2026-06-03T23:59:00Z'));
    expect(set).toHaveBeenCalledWith({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="hedgerow.ics"',
      'Cache-Control': 'no-store',
    });
  });

  it('answers an unknown link, or a token that is not one string, with 404', async () => {
    const { app, feeds, res, set } = controllers(null);
    await expect(app.feed('a'.repeat(64), res)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.feed(['a', 'b'], res)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.feed(undefined, res)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(feeds.feed).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
  });

  it('reports, makes, and turns off the member’s link for the property', async () => {
    const { settings, feeds } = controllers(null);
    const user = { id: 'u1' } as never;
    expect(await settings.status(user, 'g1')).toEqual({ madeAt: null });
    expect(await settings.make(user, 'g1')).toEqual({ token: 'f'.repeat(64) });
    await settings.turnOff(user, 'g1');
    expect(feeds.turnOff).toHaveBeenCalledWith('u1', 'g1');
  });
});

import type { CalendarEntryDto, ReminderItemDto } from '@hedgerow/shared-types';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CalendarFeedService } from './calendar-feed';

const task = (over: Partial<ReminderItemDto>): ReminderItemDto => ({
  plantingId: 'p1',
  kind: 'water',
  dueOn: '2026-06-02',
  urgency: 'upcoming',
  intervalDays: 3,
  plantId: 'tomato',
  commonName: 'Tomato',
  species: 'Solanum lycopersicum',
  cultivar: 'Cherry',
  plantType: 'vegetable',
  status: 'active',
  required: true,
  rainNote: null,
  bedName: 'North, by the shed',
  ...over,
});

const entry = (over: Partial<CalendarEntryDto>): CalendarEntryDto =>
  ({
    plantId: 'kale',
    commonName: 'Kale',
    cultivar: null,
    planted: false,
    planned: false,
    windows: {
      indoorStart: {
        earliest: { month: 2, day: 1 },
        latest: { month: 2, day: 28 },
        wrapsYear: false,
      },
      outdoorSow: {
        earliest: { month: 3, day: 15 },
        latest: { month: 4, day: 30 },
        wrapsYear: false,
      },
      transplant: {
        earliest: { month: 5, day: 1 },
        latest: { month: 5, day: 31 },
        wrapsYear: false,
      },
      fallSow: { earliest: { month: 12, day: 1 }, latest: { month: 1, day: 15 }, wrapsYear: true },
      harvest: { earliest: { month: 6, day: 1 }, latest: { month: 7, day: 1 }, wrapsYear: false },
    },
    ...over,
  }) as CalendarEntryDto;

/** A property `g1` with members `u1` and, optionally, `u2`; links kept by hash in memory. */
function service(members = new Set(['u1', 'u2'])) {
  const rows = new Map<string, { userId: string; gardenId: string; hash: string; at: Date }>();
  const feeds = {
    save: async (userId: string, gardenId: string, hash: string) => {
      rows.set(`${userId}/${gardenId}`, { userId, gardenId, hash, at: new Date(0) });
    },
    madeAt: async (userId: string, gardenId: string) =>
      rows.get(`${userId}/${gardenId}`)?.at ?? null,
    remove: async (userId: string, gardenId: string) => {
      rows.delete(`${userId}/${gardenId}`);
    },
    resolve: async (hash: string) => {
      const row = [...rows.values()].find((r) => r.hash === hash);
      return row && members.has(row.userId)
        ? { userId: row.userId, gardenId: row.gardenId, timeZone: null }
        : null;
    },
  };
  const svc = new CalendarFeedService(feeds, {
    isMember: async (gardenId, userId) => gardenId === 'g1' && members.has(userId),
    gardenName: async () => 'Back; garden, 1',
    tasks: async () => [
      task({}),
      task({
        plantingId: 'p2',
        kind: 'harvest',
        dueOn: '2026-05-30',
        rainNote: 'Rain may cover it',
      }),
      task({ plantingId: 'b1', kind: 'scout', commonName: 'Aphids, Slugs', bedName: null }),
      task({ plantingId: 'p3', kind: 'fertilize', required: false }),
    ],
    calendar: async () => ({
      seasonYear: 2026,
      entries: [entry({}), entry({ plantId: 'leek', commonName: 'Leek', planted: true })],
      total: 2,
    }),
  });
  return { svc, rows, members };
}

const now = new Date('2026-06-01T08:30:15.123Z');

/** A feed for a property with this name and nothing to do. */
const namedFeed = (name: string) =>
  new CalendarFeedService(
    {
      save: async () => undefined,
      madeAt: async () => null,
      remove: async () => undefined,
      resolve: async () => ({ userId: 'u1', gardenId: 'g1', timeZone: null }),
    },
    {
      isMember: async () => true,
      gardenName: async () => name,
      tasks: async () => [],
      calendar: async () => ({ seasonYear: 2026, entries: [], total: 0 }),
    },
  );

/** A feed for member `u1` in `timeZone`, over a calendar read in `pages`; it records what it asked. */
function feedOver(timeZone: string | null, pages: CalendarEntryDto[][], total: number) {
  const asked = { asOf: [] as string[], pages: [] as number[] };
  const svc = new CalendarFeedService(
    {
      save: async () => undefined,
      madeAt: async () => null,
      remove: async () => undefined,
      resolve: async () => ({ userId: 'u1', gardenId: 'g1', timeZone }),
    },
    {
      isMember: async () => true,
      gardenName: async () => 'Plot',
      tasks: async (_gardenId, _userId, asOf) => {
        asked.asOf.push(asOf);
        return [];
      },
      calendar: async (_gardenId, _userId, page) => {
        asked.pages.push(page);
        return { seasonYear: 2026, entries: pages[page - 1] ?? [], total };
      },
    },
  );
  return { svc, asked };
}

describe('CalendarFeedService (ADR 0055)', () => {
  it('makes a link that is not stored as is, and says when it was made', async () => {
    const { svc, rows } = service();
    expect(await svc.status('u1', 'g1')).toEqual({ madeAt: null });
    const token = await svc.make('u1', 'g1');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect([...rows.values()][0]!.hash).not.toBe(token);
    expect(await svc.status('u1', 'g1')).toEqual({ madeAt: '1970-01-01T00:00:00.000Z' });
  });

  it('shows the tasks and the windows of crops not yet planted, as all-day events', async () => {
    const { svc } = service();
    const ics = (await svc.feed(await svc.make('u1', 'g1'), now))!;
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('X-WR-CALNAME:Back\\; garden\\, 1 (Hedgerow)\r\n');
    const events = ics.split('BEGIN:VEVENT').slice(1);
    expect(events).toHaveLength(7);
    expect(events[0]).toBe(
      '\r\nUID:task-water-p1@hedgerow\r\nDTSTAMP:20260601T083015Z\r\n' +
        'DTSTART;VALUE=DATE:20260602\r\nDTEND;VALUE=DATE:20260603\r\n' +
        'SUMMARY:Water Tomato (Cherry)\r\nDESCRIPTION:Bed: North\\, by the shed\r\n' +
        'TRANSP:TRANSPARENT\r\nEND:VEVENT\r\n',
    );
    expect(events[1]).toContain('SUMMARY:Harvest Tomato (Cherry)');
    expect(events[1]).toContain('DESCRIPTION:Bed: North\\, by the shed\\nRain may cover it');
    expect(events[2]).toContain('SUMMARY:Scout for Aphids\\, Slugs');
    expect(events[2]).not.toContain('DESCRIPTION');
    // The optional fertilize task and the planted leek are left out.
    expect(ics).not.toContain('Fertilize');
    expect(ics).not.toContain('Leek');
    expect(events[3]).toContain('SUMMARY:Start Kale indoors');
    expect(events[4]).toContain('UID:window-outdoorSow-kale-2026-g1@hedgerow');
    expect(events[4]).toContain('DTSTART;VALUE=DATE:20260315\r\nDTEND;VALUE=DATE:20260501');
    expect(events[4]).toContain('SUMMARY:Sow Kale');
    expect(events[5]).toContain('SUMMARY:Plant out Kale');
    // A window across New Year ends in the next year.
    expect(events[6]).toContain('DTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20270116');
    expect(events[6]).toContain('SUMMARY:Sow Kale for fall');
  });

  it('folds long lines at 75 octets without splitting a character', async () => {
    const ics = (await namedFeed('é'.repeat(80)).feed('a'.repeat(64), now))!;
    const lines = ics.split('\r\n');
    for (const line of lines) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    const name = lines.findIndex((l) => l.startsWith('X-WR-CALNAME:'));
    const unfolded = [lines[name], ...lines.slice(name + 1).filter((l) => l.startsWith(' '))]
      .map((l, i) => (i === 0 ? l : l!.slice(1)))
      .join('');
    expect(unfolded).toBe(`X-WR-CALNAME:${'é'.repeat(80)} (Hedgerow)`);
  });

  it('keeps a name with a lone carriage return or a control character on its own line', async () => {
    const ics = (await namedFeed('Back\rEND:VCALENDAR\r\nX\n\u0000Y\u007f\tZ').feed(
      'a'.repeat(64),
      now,
    ))!;
    expect(ics).toContain(
      'X-WR-CALNAME:Back\\nEND:VCALENDAR\\nX\\nY\tZ (Hedgerow)\r\nREFRESH-INTERVAL',
    );
    expect(ics.match(/END:VCALENDAR\r\n/g)).toHaveLength(1);
  });

  it('never lets a name add a line or a control character to the feed', async () => {
    const lineCount = (ics: string) => ics.split('\r\n').filter((l) => !l.startsWith(' ')).length;
    const plain = lineCount((await namedFeed('').feed('a'.repeat(64), now))!);
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: 'binary' }), async (name) => {
        const ics = (await namedFeed(name).feed('a'.repeat(64), now))!;
        expect(lineCount(ics)).toBe(plain);
        expect(ics.replaceAll('\r\n', '')).not.toMatch(/(?!\t)\p{Cc}/u);
      }),
    );
  });

  it('stops a link that was replaced or turned off, or whose member left', async () => {
    const { svc, members } = service();
    const first = await svc.make('u1', 'g1');
    const second = await svc.make('u1', 'g1');
    expect(await svc.feed(first, now)).toBeNull();
    expect(await svc.feed(second, now)).not.toBeNull();
    await svc.turnOff('u1', 'g1');
    expect(await svc.feed(second, now)).toBeNull();

    const friends = await svc.make('u2', 'g1');
    members.delete('u2');
    expect(await svc.feed(friends, now)).toBeNull();
  });

  it('answers a malformed link with nothing, and refuses a non-member', async () => {
    const { svc } = service();
    expect(await svc.feed('not-a-token', now)).toBeNull();
    await expect(svc.make('u3', 'g1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.status('u1', 'other')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.turnOff('u3', 'g1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it("lists the tasks as of the member's own day, in their time zone (#582)", async () => {
    // 02:00 UTC on 2 June is still the evening of 1 June in New York.
    const late = new Date('2026-06-02T02:00:00Z');
    const newYork = feedOver('America/New_York', [], 0);
    await newYork.svc.feed('a'.repeat(64), late);
    expect(newYork.asked.asOf).toEqual(['2026-06-01']);
    const tokyo = feedOver('Asia/Tokyo', [], 0);
    await tokyo.svc.feed('a'.repeat(64), late);
    expect(tokyo.asked.asOf).toEqual(['2026-06-02']);
  });

  it('shows every window of a calendar longer than one page (#584)', async () => {
    const onPage = (n: number, from: number) =>
      Array.from({ length: n }, (_, i) =>
        entry({ plantId: `crop-${from + i}`, commonName: `Crop ${from + i}` }),
      );
    const { svc, asked } = feedOver(null, [onPage(2, 1), onPage(1, 3)], 3);
    const ics = (await svc.feed('a'.repeat(64), now))!;
    expect(asked.pages).toEqual([1, 2]);
    for (const name of ['Crop 1', 'Crop 2', 'Crop 3']) expect(ics).toContain(`SUMMARY:Sow ${name}`);
  });

  it('stops reading pages when the calendar shrinks while it is read', async () => {
    const { svc, asked } = feedOver(null, [[entry({})]], 5);
    expect(await svc.feed('a'.repeat(64), now)).toContain('SUMMARY:Sow Kale');
    expect(asked.pages).toEqual([1, 2]);
  });
});

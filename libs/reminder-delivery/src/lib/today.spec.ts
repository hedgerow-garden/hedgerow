import type { CalendarEntryDto, ReminderItemDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { todayFor, type TodaySources } from './today';

const reminder = (over: Partial<ReminderItemDto>): ReminderItemDto => ({
  plantingId: 'p1',
  kind: 'water',
  dueOn: '2026-06-01',
  urgency: 'dueToday',
  intervalDays: 7,
  plantId: 'tomato',
  commonName: 'Tomato',
  species: 'Solanum lycopersicum',
  cultivar: 'Cherry',
  plantType: 'vegetable',
  status: 'active',
  required: true,
  rainNote: null,
  bedName: 'North',
  ...over,
});

// Sowing window open all year, so "this week" is always true.
const window = { earliest: { month: 1, day: 1 }, latest: { month: 12, day: 31 }, wrapsYear: false };
const entry = (over: Partial<CalendarEntryDto>): CalendarEntryDto =>
  ({
    plantId: 'kale',
    commonName: 'Kale',
    cultivar: null,
    planted: false,
    windows: {
      indoorStart: null,
      outdoorSow: window,
      transplant: null,
      fallSow: null,
      harvest: null,
    },
    ...over,
  }) as CalendarEntryDto;

function sources(over: Partial<TodaySources> = {}): TodaySources {
  return {
    gardens: async () => [
      { id: 'a', name: 'Home', myRole: 'owner' },
      { id: 'b', name: 'Allotment', myRole: 'viewer' },
    ],
    reminders: async (gardenId) =>
      gardenId === 'a'
        ? [
            reminder({}),
            reminder({ plantingId: 'p2', kind: 'harvest', urgency: 'overdue' }),
            reminder({ plantingId: 'p3', urgency: 'upcoming' }),
            reminder({ plantingId: 'p4', required: false }),
          ]
        : [reminder({ plantingId: 'p5', bedName: null })],
    calendar: async (gardenId) =>
      gardenId === 'a' ? [entry({}), entry({ plantId: 'bean', planted: true })] : [],
    weather: async () => [],
    ...over,
  };
}

describe('todayFor', () => {
  it('lists due and overdue care and unplanted crops to start, per property', async () => {
    const today = await todayFor(sources(), 'u', '2026-06-01');
    expect(today.tasks.map((t) => [t.gardenName, t.kind, t.title, t.canEdit])).toEqual([
      ['Home', 'dueToday', 'Water Tomato (Cherry)', true],
      ['Home', 'overdue', 'Harvest Tomato (Cherry)', true],
      ['Home', 'thisWeek', 'Start Kale', undefined],
      ['Allotment', 'dueToday', 'Water Tomato (Cherry)', false],
    ]);
    expect(today.tasks[0]?.reminder).toEqual({
      plantingId: 'p1',
      kind: 'water',
      dueOn: '2026-06-01',
      intervalDays: 7,
    });
    expect(today.gardens).toEqual([
      { id: 'a', overdue: 1, thisWeek: 1 },
      { id: 'b', overdue: 0, thisWeek: 0 },
    ]);
  });

  it('lists a crop whose fall sowing is due', async () => {
    const fallOnly = entry({
      plantId: 'lettuce',
      commonName: 'Lettuce',
      windows: {
        indoorStart: null,
        outdoorSow: null,
        transplant: null,
        fallSow: window,
        harvest: null,
      },
    });
    const calendar = async () => [
      fallOnly,
      entry({
        plantId: 'leek',
        commonName: 'Leek',
        windows: {
          indoorStart: window,
          outdoorSow: null,
          transplant: null,
          fallSow: null,
          harvest: null,
        },
      }),
    ];
    const today = await todayFor(sources({ calendar }), 'u', '2026-08-25');
    expect(today.tasks.filter((t) => t.kind === 'thisWeek').map((t) => t.title)).toEqual([
      'Start Lettuce',
      'Start Lettuce',
    ]);
  });

  it('names a bed’s Scout task by the pests to look for', async () => {
    const reminders = async () => [
      reminder({
        plantingId: 'b1',
        kind: 'scout',
        commonName: 'Aphids, Flea beetles',
        cultivar: null,
      }),
    ];
    const today = await todayFor(
      sources({ reminders, calendar: async () => [] }),
      'u',
      '2026-06-01',
    );
    expect(today.tasks[0]).toMatchObject({
      title: 'Scout for Aphids, Flea beetles',
      bedName: 'North',
      reminder: { plantingId: 'b1', kind: 'scout' },
    });
  });

  it('carries the member who looks after a task’s bed (#306)', async () => {
    const ann = { userId: '00000000-0000-4000-8000-000000000002', name: 'Ann' };
    const reminders = async () => [reminder({ assignee: ann }), reminder({ plantingId: 'p2' })];
    const today = await todayFor(
      sources({ reminders, calendar: async () => [] }),
      'u',
      '2026-06-01',
    );
    expect(today.tasks.map((t) => t.assignee)).toEqual([ann, undefined, ann, undefined]);
  });

  it('skips a property whose reminders or calendar cannot be read', async () => {
    const fail = async () => {
      throw new Error('gone');
    };
    const today = await todayFor(sources({ reminders: fail, calendar: fail }), 'u', '2026-06-01');
    expect(today.tasks).toEqual([]);
    expect(today.gardens).toHaveLength(2);
  });

  it('carries each property’s weather alerts, and still shows Today when a forecast fails', async () => {
    const frost = {
      kind: 'frost' as const,
      date: '2026-06-02',
      tempC: -1,
      plantings: [{ name: 'Tomato', bedName: 'North' }],
    };
    const today = await todayFor(
      sources({
        weather: async (gardenId) => {
          if (gardenId === 'b') throw new Error('forecast down');
          return [frost];
        },
      }),
      'u',
      '2026-06-01',
    );
    expect(today.alerts).toEqual([{ ...frost, gardenId: 'a', gardenName: 'Home' }]);
    expect(today.tasks.length).toBeGreaterThan(0);
  });

  it('reads every property’s sources at once, and keeps property order', async () => {
    // Each call waits until all six (2 properties × 3 sources) have started,
    // so reading them one after another never finishes.
    const base = sources();
    let started = 0;
    let allStarted!: () => void;
    const gate = new Promise<void>((resolve) => (allStarted = resolve));
    const gated =
      <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        if (++started === 6) allStarted();
        await gate;
        // The first property answers last.
        if (args[0] === 'a') await new Promise((resolve) => setTimeout(resolve, 5));
        return fn(...args);
      };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const today = await Promise.race([
      todayFor(
        {
          gardens: (userId) => base.gardens(userId),
          reminders: gated((id: string, userId: string, asOf: string) =>
            base.reminders(id, userId, asOf),
          ),
          calendar: gated((id: string, userId: string) => base.calendar(id, userId)),
          weather: gated((id: string, asOf: string) => base.weather(id, asOf)),
        },
        'u',
        '2026-06-01',
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`only ${started} of 6 reads started`)), 1000);
      }),
    ]).finally(() => clearTimeout(timer));
    expect(today.gardens.map((g) => g.id)).toEqual(['a', 'b']);
    expect(today.tasks.map((t) => t.gardenName)).toEqual(['Home', 'Home', 'Home', 'Allotment']);
  });

  it('works on a few properties at a time, so one member cannot take the whole pool, in order', async () => {
    let open = 0;
    let most = 0;
    const gardens = Array.from({ length: 10 }, (_, i) => ({
      id: `g${i}`,
      name: `Plot ${i}`,
      myRole: 'owner' as const,
    }));
    const result = await todayFor(
      sources({
        gardens: async () => gardens,
        reminders: async (gardenId) => {
          open += 1;
          most = Math.max(most, open);
          // Later properties answer sooner, so order must come from the list.
          for (let tick = Number(gardenId.slice(1)); tick < 10; tick++) await Promise.resolve();
          open -= 1;
          return [reminder({ plantingId: gardenId })];
        },
        calendar: async () => [],
      }),
      'u1',
      '2026-06-01',
    );
    expect(most).toBe(3);
    expect(result.gardens.map((g) => g.id)).toEqual(gardens.map((g) => g.id));
  });
});

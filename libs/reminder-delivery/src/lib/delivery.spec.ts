import type { TodayDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { ReminderDelivery, type Channel, type DeliveryStore, type Recipient } from './delivery';

const due: TodayDto = {
  tasks: [
    { gardenId: 'g', gardenName: 'Home', kind: 'dueToday', title: 'Water Basil', bedName: null },
  ],
  gardens: [],
};

function memoryStore(recipients: Recipient[]) {
  const claimed = new Set<string>();
  const removed: string[] = [];
  const store: DeliveryStore = {
    recipients: async () => recipients,
    claim: async (userId: string, channel: Channel, day: string) => {
      const key = `${userId}:${channel}:${day}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    release: async (userId: string, channel: Channel, day: string) => {
      claimed.delete(`${userId}:${channel}:${day}`);
    },
    removePush: async (endpoint: string) => {
      removed.push(endpoint);
    },
  };
  return { store, claimed, removed };
}

const device = (endpoint: string) => ({ endpoint, p256dh: 'k', auth: 'a' });
const ann: Recipient = {
  userId: 'ann',
  email: 'ann@example.com',
  emailDigest: true,
  timeZone: 'UTC',
  push: [device('phone'), device('laptop')],
};

/** Midday UTC on a day: past the reminder hour for a member in UTC. */
const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const options = { reminderHour: 7 };

describe('ReminderDelivery', () => {
  it('sends one push and one email a day, and drops a device the browser has dropped', async () => {
    const { store, removed } = memoryStore([ann]);
    const pushed: string[] = [];
    const mailed: string[] = [];
    const delivery = new ReminderDelivery(
      store,
      async () => due,
      {
        push: {
          send: async (sub) => {
            pushed.push(sub.endpoint);
            return sub.endpoint === 'laptop' ? 'gone' : 'sent';
          },
        },
        email: { send: async (to, subject) => void mailed.push(`${to}: ${subject}`) },
      },
      options,
    );
    expect(await delivery.run(noon('2026-06-01'))).toEqual({ push: 1, email: 1 });
    expect(pushed).toEqual(['phone', 'laptop']);
    expect(removed).toEqual(['laptop']);
    expect(mailed).toEqual(['ann@example.com: Hedgerow: 1 task today']);
    // A second run the same day sends nothing; the next day sends again.
    expect(await delivery.run(noon('2026-06-01'))).toEqual({ push: 0, email: 0 });
    expect(await delivery.run(noon('2026-06-02'))).toEqual({ push: 1, email: 1 });
  });

  it('gives the day back after a failed send, so a later run retries', async () => {
    const { store, claimed } = memoryStore([ann]);
    let fail = true;
    const delivery = new ReminderDelivery(
      store,
      async () => due,
      {
        push: {
          send: async () => {
            if (fail) throw new Error('offline');
            return 'sent';
          },
        },
        email: {
          send: async () => {
            if (fail) throw new Error('smtp down');
          },
        },
      },
      options,
    );
    expect(await delivery.run(noon('2026-06-01'))).toEqual({ push: 0, email: 0 });
    expect(claimed.size).toBe(0);
    fail = false;
    expect(await delivery.run(noon('2026-06-01'))).toEqual({ push: 1, email: 1 });
  });

  it('skips channels without a sender, members without a channel, and days with nothing due', async () => {
    const quiet: Recipient = {
      userId: 'bo',
      email: 'bo@example.com',
      emailDigest: false,
      timeZone: 'UTC',
      push: [],
    };
    const { store, claimed } = memoryStore([ann, quiet]);
    let asked = 0;
    const emailOnly = new ReminderDelivery(
      store,
      async (userId) => {
        asked += 1;
        if (userId === 'bo') throw new Error('should not be asked');
        return { tasks: [], gardens: [] };
      },
      { email: { send: async () => undefined } },
      { ...options, appUrl: 'https://garden.example' },
    );
    expect(await emailOnly.run(noon('2026-06-01'))).toEqual({ push: 0, email: 0 });
    expect(asked).toBe(1);
    expect(claimed.size).toBe(0);
  });

  it('carries on when one member’s tasks cannot be read', async () => {
    const other: Recipient = { ...ann, userId: 'cy' };
    const { store } = memoryStore([ann, other]);
    const delivery = new ReminderDelivery(
      store,
      async (userId) => {
        if (userId === 'ann') throw new Error('db hiccup');
        return due;
      },
      { email: { send: async () => undefined } },
      options,
    );
    expect(await delivery.run(noon('2026-06-01'))).toEqual({ push: 0, email: 1 });
  });

  it('builds no Today for a member already sent everything today', async () => {
    const sentToday: Recipient = { ...ann, lastSent: { push: '2026-06-01', email: '2026-06-01' } };
    const emailOwed: Recipient = { ...ann, userId: 'cy', lastSent: { push: '2026-06-01' } };
    const { store } = memoryStore([sentToday, emailOwed]);
    const built: string[] = [];
    const mailed: string[] = [];
    const delivery = new ReminderDelivery(
      store,
      async (userId) => {
        built.push(userId);
        return due;
      },
      {
        push: { send: async () => 'sent' },
        email: { send: async (to) => void mailed.push(to) },
      },
      options,
    );
    expect(await delivery.run(noon('2026-06-01'))).toEqual({ push: 0, email: 1 });
    expect(built).toEqual(['cy']);
  });

  it('sends a frost warning on a day with no care due, in the member\u2019s units', async () => {
    const { store } = memoryStore([{ ...ann, units: 'metric', push: [device('phone')] }]);
    const pushed: string[] = [];
    const frostOnly: TodayDto = {
      tasks: [],
      gardens: [],
      alerts: [
        {
          gardenId: 'g',
          gardenName: 'Home',
          kind: 'frost',
          date: '2026-11-18',
          tempC: -2,
          plantings: [{ name: 'Tomato', bedName: 'North' }],
        },
      ],
    };
    const delivery = new ReminderDelivery(
      store,
      async () => frostOnly,
      {
        push: { send: async (_sub, payload) => (pushed.push(payload), 'sent') },
      },
      options,
    );
    expect(await delivery.run(noon('2026-11-17'))).toEqual({ push: 1, email: 0 });
    expect(JSON.parse(pushed[0]!).notification.title).toBe('Frost likely Wed, Nov 18 (low -2 °C)');
  });

  it('sends nothing for a frost alert whose every bed is covered (#315)', async () => {
    const { store } = memoryStore([{ ...ann, push: [device('phone')] }]);
    const allCovered: TodayDto = {
      tasks: [],
      gardens: [],
      alerts: [
        {
          gardenId: 'g',
          gardenName: 'Home',
          kind: 'frost',
          date: '2026-11-18',
          tempC: -2,
          plantings: [],
          covered: [{ bedId: '00000000-0000-4000-8000-000000000001', bedName: 'North' }],
        },
      ],
    };
    const delivery = new ReminderDelivery(
      store,
      async () => allCovered,
      { push: { send: async () => 'sent' } },
      options,
    );
    expect(await delivery.run(noon('2026-11-17'))).toEqual({ push: 0, email: 0 });
  });

  it('sends a task in an assigned bed only to the member who looks after it (#306)', async () => {
    const bob: Recipient = { ...ann, userId: 'bob', email: 'bob@example.com', push: [] };
    const { store } = memoryStore([ann, bob]);
    const mailed: string[] = [];
    const shared = due.tasks[0]!;
    const assigned: TodayDto = {
      gardens: [],
      tasks: [{ ...shared, title: 'Water Kale', assignee: { userId: 'ann', name: 'Ann' } }, shared],
    };
    const delivery = new ReminderDelivery(
      store,
      async () => assigned,
      { email: { send: async (to, _subject, text) => void mailed.push(`${to}: ${text}`) } },
      options,
    );
    await delivery.run(noon('2026-06-01'));
    expect(mailed[0]).toContain('Water Kale');
    expect(mailed[1]).toMatch(/^bob@example.com: /);
    expect(mailed[1]).not.toContain('Water Kale');
    expect(mailed[1]).toContain('Water Basil');
  });

  it('sends each member at the reminder hour of their own day, for that day', async () => {
    const auckland: Recipient = { ...ann, userId: 'kiri', timeZone: 'Pacific/Auckland' };
    const losAngeles: Recipient = { ...ann, userId: 'lou', timeZone: 'America/Los_Angeles' };
    const { store, claimed } = memoryStore([auckland, losAngeles]);
    const delivery = new ReminderDelivery(
      store,
      async () => due,
      { email: { send: async () => undefined } },
      options,
    );
    // 19:00 UTC on 1 June is 07:00 on 2 June in Auckland, and 12:00 on 1 June in Los Angeles.
    expect(await delivery.run(new Date('2026-06-01T19:00:00Z'))).toEqual({ push: 0, email: 2 });
    expect([...claimed].sort()).toEqual(['kiri:email:2026-06-02', 'lou:email:2026-06-01']);
  });

  it('leaves a member before their reminder hour for a later run', async () => {
    const { store } = memoryStore([{ ...ann, timeZone: 'America/Los_Angeles' }]);
    const delivery = new ReminderDelivery(
      store,
      async () => due,
      { email: { send: async () => undefined } },
      options,
    );
    // 13:59 UTC is 06:59 in Los Angeles (summer time): not yet; 14:00 is 07:00.
    expect(await delivery.run(new Date('2026-06-01T13:59:00Z'))).toEqual({ push: 0, email: 0 });
    expect(await delivery.run(new Date('2026-06-01T14:00:00Z'))).toEqual({ push: 0, email: 1 });
  });
});

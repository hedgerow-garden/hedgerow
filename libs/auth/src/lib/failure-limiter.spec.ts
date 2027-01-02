import { describe, expect, it } from 'vitest';
import { FailureLimiter, type FailureStore } from './failure-limiter';

/** Failures kept in memory, as the database keeps them. */
function memoryStore() {
  const rows: { keyHash: string; at: Date }[] = [];
  const store: FailureStore = {
    since: async (keyHash, since) =>
      rows.filter((r) => r.keyHash === keyHash && r.at > since).map((r) => r.at),
    add: async (keyHash, at, forgetBefore) => {
      rows.splice(0, rows.length, ...rows.filter((r) => r.at >= forgetBefore));
      rows.push({ keyHash, at });
    },
    clear: async (keyHash) => {
      rows.splice(0, rows.length, ...rows.filter((r) => r.keyHash !== keyHash));
    },
  };
  return { store, rows };
}

describe('FailureLimiter', () => {
  it('blocks a key after max failures in the window, until the oldest ages out', async () => {
    let now = 0;
    const limiter = new FailureLimiter(
      memoryStore().store,
      { scope: 'test', max: 3, windowMs: 1000 },
      () => now,
    );
    for (const t of [0, 100, 200]) {
      now = t;
      expect(await limiter.retryAfterMs('a')).toBe(0);
      await limiter.fail('a');
    }
    now = 300;
    expect(await limiter.retryAfterMs('a')).toBe(700);
    expect(await limiter.retryAfterMs('b')).toBe(0);
    now = 1000;
    expect(await limiter.retryAfterMs('a')).toBe(0);
  });

  it('forgets a key on success', async () => {
    const limiter = new FailureLimiter(
      memoryStore().store,
      { scope: 'test', max: 1, windowMs: 1000 },
      () => 0,
    );
    await limiter.fail('a');
    expect(await limiter.retryAfterMs('a')).toBe(1000);
    await limiter.clear('a');
    expect(await limiter.retryAfterMs('a')).toBe(0);
  });

  it('keeps only a hash of each key, counted apart in each scope, and shares counts between instances', async () => {
    const { store, rows } = memoryStore();
    const one = new FailureLimiter(
      store,
      { scope: 'sign_in_email', max: 1, windowMs: 1000 },
      () => 0,
    );
    const again = new FailureLimiter(
      store,
      { scope: 'sign_in_email', max: 1, windowMs: 1000 },
      () => 0,
    );
    const other = new FailureLimiter(
      store,
      { scope: 'reset_email', max: 1, windowMs: 1000 },
      () => 0,
    );
    await one.fail('ann@example.com');
    expect(await again.retryAfterMs('ann@example.com')).toBe(1000);
    expect(await other.retryAfterMs('ann@example.com')).toBe(0);
    expect(JSON.stringify(rows)).not.toContain('ann');
    expect(rows[0]?.keyHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a window longer than a day, since older failures are deleted', () => {
    expect(
      () =>
        new FailureLimiter(memoryStore().store, {
          scope: 'x',
          max: 1,
          windowMs: 25 * 60 * 60 * 1000,
        }),
    ).toThrow('A failure window is a day at most');
  });
});

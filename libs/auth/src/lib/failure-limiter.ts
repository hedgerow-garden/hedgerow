import { createHash } from 'node:crypto';

/** Where failed attempts are kept, by the hash of what was limited. */
export interface FailureStore {
  /** When each failure for this key after `since` happened, oldest first. */
  since(keyHash: string, since: Date): Promise<Date[]>;
  /** Records a failure, and forgets every key's failures from before `forgetBefore`. */
  add(keyHash: string, at: Date, forgetBefore: Date): Promise<void>;
  clear(keyHash: string): Promise<void>;
}

/** The longest window a limiter may use: older failures are deleted for every key. */
export const FAILURE_WINDOW_MAX_MS = 24 * 60 * 60 * 1000;

/**
 * Counts failed attempts per key (an email address, a client IP) in a sliding
 * window, so guessing passwords or probing for accounts slows to a crawl.
 * Successful attempts are never counted. The counts live in a
 * {@link FailureStore}, so they hold across restarts and API instances; the
 * store sees only a hash of each key.
 *
 * @see ADR 0066
 */
export class FailureLimiter {
  /**
   * @param scope - Names what is limited (`sign_in_email`), so one key counts
   *   separately in each limiter.
   * @param windowMs - At most {@link FAILURE_WINDOW_MAX_MS}.
   */
  constructor(
    private readonly store: FailureStore,
    private readonly scope: string,
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {
    if (windowMs > FAILURE_WINDOW_MAX_MS) throw new Error('A failure window is a day at most');
  }

  /**
   * How long `key` must wait before it may try again.
   *
   * @returns Milliseconds; 0 when it may try now.
   */
  async retryAfterMs(key: string): Promise<number> {
    const now = this.now();
    const recent = await this.store.since(this.hash(key), new Date(now - this.windowMs));
    // The failure that has to age out before one more is allowed.
    const oldest = recent.length < this.max ? undefined : recent[recent.length - this.max];
    if (oldest === undefined) return 0;
    return Math.max(0, oldest.getTime() + this.windowMs - now);
  }

  async fail(key: string): Promise<void> {
    const now = this.now();
    await this.store.add(this.hash(key), new Date(now), new Date(now - FAILURE_WINDOW_MAX_MS));
  }

  async clear(key: string): Promise<void> {
    await this.store.clear(this.hash(key));
  }

  private hash(key: string): string {
    return createHash('sha256').update(`${this.scope}:${key}`).digest('hex');
  }
}

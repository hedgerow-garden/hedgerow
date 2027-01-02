import { FailureLimiter, type FailureStore } from '@hedgerow/auth';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** The sign-in limits, over one store so every API instance shares the counts (ADR 0066). */
export class AuthLimits {
  /** Failed sign-ins per email address. */
  readonly signInByEmail: FailureLimiter;
  /** Failed sign-ins, sign-ups for a taken address, and bad reset links, per client IP. */
  readonly byIp: FailureLimiter;
  /** Reset emails per address, sent or not, so nobody floods an inbox. */
  readonly resetsByEmail: FailureLimiter;
  /** Wrong passwords per member, so a left-open session cannot guess it. */
  readonly reauthByUser: FailureLimiter;

  constructor(store: FailureStore) {
    this.signInByEmail = new FailureLimiter(store, {
      scope: 'sign_in_email',
      max: 5,
      windowMs: FIFTEEN_MINUTES,
    });
    this.byIp = new FailureLimiter(store, {
      scope: 'client_ip',
      max: 30,
      windowMs: FIFTEEN_MINUTES,
    });
    this.resetsByEmail = new FailureLimiter(store, {
      scope: 'reset_email',
      max: 3,
      windowMs: FIFTEEN_MINUTES,
    });
    this.reauthByUser = new FailureLimiter(store, {
      scope: 'reauth_user',
      max: 5,
      windowMs: FIFTEEN_MINUTES,
    });
  }
}

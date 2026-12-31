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
  readonly wrongPassword: FailureLimiter;

  constructor(store: FailureStore) {
    this.signInByEmail = new FailureLimiter(store, 'sign_in_email', 5, FIFTEEN_MINUTES);
    this.byIp = new FailureLimiter(store, 'client_ip', 30, FIFTEEN_MINUTES);
    this.resetsByEmail = new FailureLimiter(store, 'reset_email', 3, FIFTEEN_MINUTES);
    this.wrongPassword = new FailureLimiter(store, 'wrong_password', 5, FIFTEEN_MINUTES);
  }
}

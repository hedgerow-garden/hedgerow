import { AuthService } from '@hedgerow/auth';
import {
  AccountRepository,
  PasswordResetRepository,
  SessionRepository,
} from '@hedgerow/account-data';
import { transactionOn, type AppDatabase } from '@hedgerow/database';

/** The one way the API, its command-line tools, and its tests build accounts and sessions. */
export function openAuthService(db: AppDatabase): AuthService {
  return new AuthService(
    new AccountRepository(db),
    new SessionRepository(db),
    new PasswordResetRepository(db),
    transactionOn(db, (tx) => ({
      accounts: new AccountRepository(tx),
      sessions: new SessionRepository(tx),
      resets: new PasswordResetRepository(tx),
    })),
  );
}

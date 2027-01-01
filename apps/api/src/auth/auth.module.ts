import { Global, Inject, Module } from '@nestjs/common';
import { AuthService } from '@hedgerow/auth';
import { AuthFailureRepository } from '@hedgerow/account-data';
import type { AppDatabase } from '@hedgerow/database';
import { DATABASE } from '../database/database.tokens';
import { openAuthService } from './auth-service.factory';
import { AccountController } from './account.controller';
import { AuthLimits } from './auth-limits';
import { AuthController } from './auth.controller';
import { SessionGuard } from './session.guard';

@Global()
@Module({
  controllers: [AuthController, AccountController],
  providers: [
    {
      provide: AuthService,
      useFactory: (bundle: { db: AppDatabase }) => openAuthService(bundle.db),
      inject: [DATABASE],
    },
    {
      provide: AuthLimits,
      useFactory: (bundle: { db: AppDatabase }) =>
        new AuthLimits(new AuthFailureRepository(bundle.db)),
      inject: [DATABASE],
    },
    SessionGuard,
  ],
  exports: [AuthService, SessionGuard],
})
export class AuthModule {
  constructor(@Inject(DATABASE) _db: { db: AppDatabase }) {}
}

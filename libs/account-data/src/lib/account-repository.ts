import { and, eq, ne } from 'drizzle-orm';
import {
  gardenMemberships,
  gardens,
  isUniqueViolation,
  users,
  type AppDatabase,
} from '@hedgerow/database';

/** The columns an account is read as; never its password hash unless asked. */
const ACCOUNT = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  role: users.role,
  units: users.units,
  showConventional: users.showConventional,
};

/** Accounts: the `users` table. Callers pass emails already trimmed and lower-cased. */
export class AccountRepository {
  constructor(private readonly db: AppDatabase) {}

  /** @returns `null` when an account already has the email (its unique constraint decides). */
  async create(account: {
    email: string;
    passwordHash: string;
    displayName: string | null;
    role: string;
  }) {
    try {
      const [row] = await this.db.insert(users).values(account).returning(ACCOUNT);
      return row ?? null;
    } catch (err) {
      if (isUniqueViolation(err)) return null;
      throw err;
    }
  }

  async findByEmail(email: string) {
    const [row] = await this.db
      .select({ ...ACCOUNT, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
  }

  async passwordHashOf(id: string): Promise<string | null> {
    const [row] = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row?.passwordHash ?? null;
  }

  async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, id));
  }

  async setRole(id: string, role: string): Promise<void> {
    await this.db.update(users).set({ role }).where(eq(users.id, id));
  }

  /** @returns `false` when no account has the email. */
  async setRoleByEmail(email: string, role: string): Promise<boolean> {
    const rows = await this.db
      .update(users)
      .set({ role })
      .where(eq(users.email, email))
      .returning({ id: users.id });
    return rows.length > 0;
  }

  async setUnits(id: string, units: string): Promise<void> {
    await this.db.update(users).set({ units }).where(eq(users.id, id));
  }

  async setShowConventional(id: string, show: boolean): Promise<void> {
    await this.db.update(users).set({ showConventional: show }).where(eq(users.id, id));
  }

  /** Names of properties the account owns that someone else also belongs to, by name. */
  async sharedPropertyNames(ownerId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ name: gardens.name })
      .from(gardens)
      .innerJoin(gardenMemberships, eq(gardenMemberships.gardenId, gardens.id))
      .where(and(eq(gardens.ownerId, ownerId), ne(gardenMemberships.userId, ownerId)))
      .orderBy(gardens.name);
    return rows.map((row) => row.name);
  }

  /** Deletes the account; the foreign keys take its sessions, memberships, and properties. */
  async delete(id: string): Promise<void> {
    await this.db.delete(users).where(eq(users.id, id));
  }
}

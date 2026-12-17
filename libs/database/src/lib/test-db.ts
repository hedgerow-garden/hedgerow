// Test-only helper: a real PostgreSQL (PGlite, PostgreSQL compiled to
// WebAssembly) in the test process, with the project's migrations applied.
// Repository tests run anywhere — no Docker, no DATABASE_URL — and count
// toward coverage. Exported only through `@hedgerow/database/testing`; excluded from coverage.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import type { AppDatabase } from './db';
import { MIGRATIONS_FOLDER } from './migrate';
import * as schema from './schema';

export interface TestDb {
  db: AppDatabase;
  /** Runs SQL with several statements, as a migration file does. */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * A fresh database with every migration applied, or only those sorting
 * before `stopBefore` (a migration file name prefix such as '0003'). Each SQL file runs through
 * PGlite's exec, which accepts several statements at once like the production
 * driver does; Drizzle's PGlite migrator prepares one statement at a time.
 */
export async function createTestDb(stopBefore?: string): Promise<TestDb> {
  const client = new PGlite({ extensions: { pgcrypto }, loadDataDir: await emptyCluster() });
  const folder = resolve(process.cwd(), MIGRATIONS_FOLDER);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith('.sql') && (!stopBefore || f < stopBefore))
    .sort()) {
    await client.exec(readFileSync(resolve(folder, file), 'utf8'));
  }
  // The PGlite and node-postgres Drizzle databases share the query API the
  // repositories use; the types differ only in driver details.
  const db = drizzle(client, { schema }) as unknown as AppDatabase;
  return {
    db,
    exec: async (text) => {
      await client.exec(text);
    },
    close: () => client.close(),
  };
}

/**
 * An empty PGlite cluster, saved once in the project's own cache directory
 * (`node_modules/.cache`, not the shared temp directory, where another user
 * could plant the file or a link in its place). Starting PGlite
 * runs initdb (about 1.3 s); loading the saved cluster takes about 0.3 s. The
 * file holds no migrations, so it never goes stale against the schema; it is
 * keyed by PGlite's version, and rebuilt if missing or unreadable.
 */
async function emptyCluster(): Promise<Blob> {
  const { version } = JSON.parse(
    readFileSync(resolve(process.cwd(), 'node_modules/@electric-sql/pglite/package.json'), 'utf8'),
  ) as { version: string };
  const dir = resolve(process.cwd(), 'node_modules/.cache/hedgerow');
  const file = join(dir, `pglite-${version}-pgcrypto.tar`);
  try {
    return new Blob([readFileSync(file)]);
  } catch {
    const fresh = new PGlite({ extensions: { pgcrypto } });
    await fresh.waitReady;
    const dump = await fresh.dumpDataDir('none');
    await fresh.close();
    // Write then rename, so a worker never reads a half-written file.
    mkdirSync(dir, { recursive: true });
    const partial = `${file}.${process.pid}.${Date.now()}`;
    writeFileSync(partial, Buffer.from(await dump.arrayBuffer()));
    renameSync(partial, file);
    return dump;
  }
}

let sequence = 0;
const unique = (prefix: string) =>
  `${prefix}-${++sequence}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * Raw SQL with the columns every migration has, so tests of an old migration
 * (a database migrated only part way) can still add users.
 */
export async function insertUser(db: AppDatabase, email = `${unique('user')}@example.com`) {
  const result = await db.execute<{ id: string; email: string; display_name: string }>(sql`
    insert into users (email, password_hash, display_name)
    values (${email}, 'x', ${email.split('@')[0]})
    returning id, email, display_name`);
  const row = (result as unknown as { rows: { id: string; email: string; display_name: string }[] })
    .rows[0]!;
  return { id: row.id, email: row.email, displayName: row.display_name };
}

/** A property with only the columns every migration has, for tests of old migrations. */
export async function insertGarden(db: AppDatabase, ownerId: string, name = unique('Garden')) {
  const result = await db.execute<{ id: string }>(sql`
    insert into gardens (owner_id, name, name_normalized)
    values (${ownerId}, ${name}, ${name.toLowerCase()})
    returning id`);
  return { id: (result as unknown as { rows: { id: string }[] }).rows[0]!.id };
}

export function gardenInput(ownerId: string, name = unique('Garden')) {
  return {
    ownerId,
    name,
    nameNormalized: name.toLowerCase(),
    notes: null,
    hardinessZone: null,
    lastFrostMonth: null,
    lastFrostDay: null,
    firstFrostMonth: null,
    firstFrostDay: null,
    monthlyMeanC: null,
    lengthInches: 240,
    widthInches: 120,
    formattedAddress: null,
    latitude: null,
    longitude: null,
    placeId: null,
  };
}

export async function insertPlant(db: AppDatabase, commonName = unique('Plant')) {
  const [plant] = await db
    .insert(schema.plants)
    .values({
      varietyKey: unique('variety'),
      commonName,
      species: 'Testus plantus',
      plantType: 'vegetable',
      zoneMin: 3,
      zoneMax: 9,
      spacingInches: 12,
      daysToMaturity: 60,
    })
    .returning();
  return plant!;
}

/**
 * A property with its owner's membership, as signing up makes one. Specs of
 * other areas use it instead of the gardens repository (ADR 0057, decision 8).
 */
export async function insertProperty(
  db: AppDatabase,
  ownerId: string,
  overrides: Partial<typeof schema.gardens.$inferInsert> = {},
) {
  const [garden] = await db
    .insert(schema.gardens)
    .values({ ...gardenInput(ownerId), ...overrides })
    .returning();
  await insertMembership(db, garden!.id, ownerId, 'owner');
  return garden!;
}

/** Gives a user a role on a property. */
export async function insertMembership(
  db: AppDatabase,
  gardenId: string,
  userId: string,
  role: 'owner' | 'collaborator' | 'viewer',
) {
  await db.insert(schema.gardenMemberships).values({ gardenId, userId, role });
}

/** A bed in the property's vegetable garden unless `areaId` names another area. */
export async function insertBed(
  db: AppDatabase,
  gardenId: string,
  overrides: Partial<typeof schema.gardenBeds.$inferInsert> = {},
) {
  const name = overrides.name ?? unique('Bed');
  const [bed] = await db
    .insert(schema.gardenBeds)
    .values({
      gardenId,
      areaId: overrides.areaId ?? (await vegetableAreaId(db, gardenId)),
      originXInches: 0,
      originYInches: 0,
      lengthInches: 48,
      widthInches: 24,
      ...overrides,
      name,
      nameNormalized: name.toLowerCase(),
    })
    .returning();
  return bed!;
}

/** A planting of a plant in a property, unplaced unless `bedId` is given. */
export async function insertPlanting(
  db: AppDatabase,
  values: { gardenId: string; plantId: string } & Partial<
    typeof schema.gardenPlantings.$inferInsert
  >,
) {
  const [planting] = await db.insert(schema.gardenPlantings).values(values).returning();
  return planting!;
}

/** The property's vegetable garden, created if missing: every bed belongs to an area. */
export async function vegetableAreaId(db: AppDatabase, gardenId: string): Promise<string> {
  const result = await db.execute<{ id: string }>(sql`
    insert into garden_areas (garden_id, name, name_normalized, kind)
    values (${gardenId}, 'Vegetable garden', 'vegetable garden', 'vegetable')
    on conflict (garden_id, name_normalized) do update set name = excluded.name
    returning id`);
  return (result as unknown as { rows: { id: string }[] }).rows[0]!.id;
}

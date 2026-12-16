// The schema the repositories query must be the one the migrations build. A
// change to the schema without a generated migration, or a hand edit to a
// migration that the schema does not follow, fails here before it reaches a
// household's database.
import { is, sql } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from './schema';
import { createTestDb, type TestDb } from './test-db';

const tables = Object.values(schema as Record<string, unknown>)
  .filter((value): value is PgTable => is(value, PgTable))
  .map((table) => getTableConfig(table));

// PostgreSQL's one-letter codes for a foreign key's ON DELETE action.
const ON_DELETE: Record<string, string> = {
  a: 'no action',
  r: 'restrict',
  c: 'cascade',
  n: 'set null',
  d: 'set default',
};

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
}, 30_000);
afterAll(async () => {
  await t.close();
});

async function rows<T>(query: ReturnType<typeof sql>): Promise<T[]> {
  const result = (await t.db.execute(query)) as unknown as { rows: T[] };
  return result.rows;
}

describe('the schema and the migrations', () => {
  it('have the same tables and columns', async () => {
    const columns = await rows<{ table_name: string; column_name: string }>(sql`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'`);
    const migrated = columns.map((c) => `${c.table_name}.${c.column_name}`).sort();
    const declared = tables
      .flatMap((table) => table.columns.map((column) => `${table.name}.${column.name}`))
      .sort();
    expect(declared).toEqual(migrated);
  });

  it('have the same foreign keys, with the same delete action', async () => {
    const keys = await rows<{ key: string }>(sql`
      select c.conrelid::regclass::text || '(' ||
        (select string_agg(a.attname, ',' order by k.ord)
           from unnest(c.conkey) with ordinality k(num, ord)
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.num) ||
        ') -> ' || c.confrelid::regclass::text || '(' ||
        (select string_agg(a.attname, ',' order by k.ord)
           from unnest(c.confkey) with ordinality k(num, ord)
           join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.num) ||
        ') on delete ' || c.confdeltype::text as key
      from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace`);
    const migrated = keys
      .map(({ key }) =>
        key.replace(/on delete (\w)$/, (_, code: string) => `on delete ${ON_DELETE[code]}`),
      )
      .sort();
    const declared = tables
      .flatMap((table) =>
        table.foreignKeys.map((foreignKey) => {
          const reference = foreignKey.reference();
          const from = reference.columns.map((column) => column.name).join(',');
          const to = reference.foreignColumns.map((column) => column.name).join(',');
          const target = getTableConfig(reference.foreignTable).name;
          return `${table.name}(${from}) -> ${target}(${to}) on delete ${foreignKey.onDelete ?? 'no action'}`;
        }),
      )
      .sort();
    expect(declared).toEqual(migrated);
  });
});

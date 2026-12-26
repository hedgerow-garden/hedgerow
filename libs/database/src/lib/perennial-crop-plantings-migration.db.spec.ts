// Migration 0035: older plantings of perennial crops become perennial (#341, ADR 0042).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER } from './migrate';
import { createTestDb, insertGarden, insertUser, type TestDb } from './test-db';

const MIGRATION = readFileSync(
  resolve(process.cwd(), MIGRATIONS_FOLDER, '0035_perennial_crop_plantings.sql'),
  'utf8',
);

const open: TestDb[] = [];
afterEach(async () => {
  for (const t of open.splice(0)) await t.close();
});

describe('migration 0035: perennial crop plantings', { timeout: 30_000 }, () => {
  it('makes annual plantings of perennial and woody non-tree plants perennial, and leaves the rest', async () => {
    const t = await createTestDb('0035');
    open.push(t);
    const user = await insertUser(t.db);
    const garden = await insertGarden(t.db, user.id);
    await t.exec(`
      insert into plants (id, variety_key, common_name, species, plant_type, perennial, zone_min, zone_max, spacing_inches)
      values
        ('00000000-0000-0000-0000-000000000001', 'asparagus', 'Asparagus', 'A', 'vegetable', true, 3, 8, 18),
        ('00000000-0000-0000-0000-000000000002', 'currant', 'Currant', 'R', 'shrub', false, 3, 7, 48),
        ('00000000-0000-0000-0000-000000000003', 'lettuce', 'Lettuce', 'L', 'vegetable', false, 3, 9, 8),
        ('00000000-0000-0000-0000-000000000004', 'apple', 'Apple', 'M', 'tree', false, 3, 8, 180);
      insert into garden_plantings (id, garden_id, plant_id, life) values
        ('00000000-0000-0000-0000-0000000000a1', '${garden.id}', '00000000-0000-0000-0000-000000000001', 'annual'),
        ('00000000-0000-0000-0000-0000000000a2', '${garden.id}', '00000000-0000-0000-0000-000000000002', 'annual'),
        ('00000000-0000-0000-0000-0000000000a3', '${garden.id}', '00000000-0000-0000-0000-000000000003', 'annual'),
        ('00000000-0000-0000-0000-0000000000a4', '${garden.id}', '00000000-0000-0000-0000-000000000004', 'tree'),
        ('00000000-0000-0000-0000-0000000000a5', '${garden.id}', '00000000-0000-0000-0000-000000000001', 'perennial');
    `);

    await t.exec(MIGRATION);

    const result = await t.db.execute<{ id: string; life: string }>(sql`
      select right(id::text, 2) as id, life from garden_plantings order by id`);
    expect((result as unknown as { rows: unknown[] }).rows).toEqual([
      { id: 'a1', life: 'perennial' },
      { id: 'a2', life: 'perennial' },
      { id: 'a3', life: 'annual' },
      { id: 'a4', life: 'tree' },
      { id: 'a5', life: 'perennial' },
    ]);
  });
});

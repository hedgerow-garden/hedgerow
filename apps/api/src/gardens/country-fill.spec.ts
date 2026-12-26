import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, insertGarden, insertUser, type TestDb } from '@hedgerow/database/testing';
import { CountryFill } from './country-fill';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

async function countryOf(id: string): Promise<string | null> {
  const result = await t.db.execute<{ country_code: string | null }>(
    sql`select country_code from gardens where id = ${id}`,
  );
  return (result as unknown as { rows: { country_code: string | null }[] }).rows[0]!.country_code;
}

describe('CountryFill (#343)', () => {
  it('gives a pinned property with no country the country of its pin', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertGarden(t.db, owner.id);
    // Near Washington, where the fixture place provider names the United States.
    await t.db.execute(sql`
      update gardens set formatted_address = 'Washington', place_id = 'osm:1',
        latitude = 38.8977, longitude = -77.0365 where id = ${garden.id}`);
    expect(await new CountryFill(t).run()).toBe(1);
    expect(await countryOf(garden.id)).toBe('US');
  });

  it('does not run at start-up with the fixture place provider', async () => {
    const owner = await insertUser(t.db);
    const garden = await insertGarden(t.db, owner.id);
    await t.db.execute(sql`
      update gardens set formatted_address = 'Washington', place_id = 'osm:2',
        latitude = 38.8977, longitude = -77.0365 where id = ${garden.id}`);
    new CountryFill(t).onApplicationBootstrap();
    expect(await countryOf(garden.id)).toBeNull();
  });
});

import { expect, test } from '@playwright/test';
import { e2eDatabase } from './e2e-database';
import { fixturePlace } from './fixture-place';
import { signedInPage } from './session';

/**
 * A plant the dataset retires (#426): its page says why and names the plant
 * to grow instead, and a planting of it can switch to that plant. The two
 * plants are this test's own rows, without a spacing, so the catalog list
 * (which leaves out plants without one) is the same for specs running beside it.
 */
test('a planting of a retired plant switches to the plant the catalog offers instead', async ({
  browser,
}) => {
  // Unique per run, even for workers that start in the same millisecond.
  const stamp = crypto.randomUUID().slice(0, 8);
  const name = `Retirement check ${stamp}`;
  const db = e2eDatabase();
  await db.connect();
  const insert = async (cultivar: string, retired: { reason: string; key: string } | null) =>
    (
      await db.query<{ id: string }>(
        `insert into plants (variety_key, common_name, species, cultivar, plant_type,
           zone_min, zone_max, spacing_inches, status, retired_reason, replaced_by_key)
         values ($1, $2, 'Daucus carota', $3, 'vegetable', 1, 13, null, $4, $5, $6)
         returning id`,
        [
          `e2e:${cultivar.toLowerCase()}-${stamp}`,
          name,
          cultivar,
          retired ? 'deprecated' : 'active',
          retired?.reason ?? null,
          retired?.key ?? null,
        ],
      )
    ).rows[0]!.id;
  try {
    const napoli = await insert('Napoli', null);
    const merida = await insert('Merida', {
      reason: 'No source shows it is still sold.',
      key: `e2e:napoli-${stamp}`,
    });

    const page = await signedInPage(browser, `retired-${stamp}@example.com`);
    const garden = (await (
      await page.request.post('/api/gardens', {
        data: { name: 'Retired plot', place: fixturePlace },
      })
    ).json()) as { id: string };
    const bed = (await (
      await page.request.post(`/api/gardens/${garden.id}/beds`, {
        data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
      })
    ).json()) as { id: string };
    const plantingId = crypto.randomUUID();
    const created = await page.request.post(`/api/gardens/${garden.id}/plantings`, {
      data: { id: plantingId, plantId: merida, bedId: bed.id, plantedOn: '2026-04-01' },
    });
    expect(created.status(), await created.text()).toBe(201);

    // Only the replacement is taken: a planting cannot become some other plant.
    const refused = await page.request.patch(`/api/gardens/${garden.id}/plantings/${plantingId}`, {
      data: { plantId: crypto.randomUUID() },
    });
    expect(refused.status()).toBe(400);

    await page.goto(`/plants/${merida}`);
    const banner = page.locator('.banner');
    await expect(banner).toContainText('No longer offered. No source shows it is still sold.');
    await expect(banner.getByRole('link', { name: `${name} (Napoli)` })).toHaveAttribute(
      'href',
      `/plants/${napoli}`,
    );

    await page.goto(`/gardens/${garden.id}/plantings`);
    const row = page.locator('.planting-row');
    await expect(row.getByText('No longer offered')).toBeVisible();
    await row.getByRole('button', { name: `Switch to ${name} (Napoli)` }).click();
    await expect(row.getByText(`${name} (Napoli)`, { exact: true })).toBeVisible();
    await expect(row.getByText('No longer offered')).toHaveCount(0);
    // Its dates stay with it.
    await expect(row.getByText('Planted Apr 1, 2026')).toBeVisible();
  } finally {
    await db.query(
      `delete from garden_plantings where plant_id in
      (select id from plants where variety_key like $1)`,
      [`e2e:%-${stamp}`],
    );
    await db.query(`delete from plants where variety_key like $1`, [`e2e:%-${stamp}`]);
    await db.end();
  }
});

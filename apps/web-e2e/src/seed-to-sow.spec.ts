import { expect, test } from '@playwright/test';
import { e2eDatabase } from './e2e-database';
import { fixturePlace } from './fixture-place';
import { signedInPage } from './session';

/**
 * Seed facts from the dataset (#307): the plant page gives them, and Bed View
 * says how much seed the bed's direct seedings still need. The plant is this
 * test's own row, without a spacing, so the catalog list (which leaves out
 * plants without one) is the same for specs running beside it.
 */
test('a plant’s seed facts show on its page, and Bed View says how much seed to sow', async ({
  browser,
}) => {
  // Unique per run, even for workers that start in the same millisecond.
  const stamp = crypto.randomUUID().slice(0, 8);
  const name = `Seed check ${stamp}`;
  const db = e2eDatabase();
  await db.connect();
  try {
    const plantId = (
      await db.query<{ id: string }>(
        `insert into plants (variety_key, common_name, species, plant_type, zone_min, zone_max,
           spacing_inches, seeds_per_gram_min, seeds_per_gram_max, min_germination_percent,
           seed_viability_years)
         values ($1, $2, 'Daucus carota', 'vegetable', 1, 13, null, 660, 880, 55, 3)
         returning id`,
        [`e2e:seed-${stamp}`, name],
      )
    ).rows[0]!.id;

    const page = await signedInPage(browser, `seed-${stamp}@example.com`);
    const api = page.request;
    const garden = (await (
      await api.post('/api/gardens', { data: { name: 'Seed plot', place: fixturePlace } })
    ).json()) as { id: string };
    const bed = (await (
      await api.post(`/api/gardens/${garden.id}/beds`, {
        data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
      })
    ).json()) as { id: string };
    const plantings = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of plantings) {
      const created = await api.post(`/api/gardens/${garden.id}/plantings`, {
        data: { id, plantId, bedId: bed.id },
      });
      expect(created.status(), await created.text()).toBe(201);
    }
    const placed = await api.put(`/api/gardens/${garden.id}/layout`, {
      data: {
        beds: [
          {
            id: bed.id,
            originXInches: 0,
            originYInches: 0,
            lengthInches: 96,
            widthInches: 48,
            orientation: 0,
          },
        ],
        placements: plantings.map((plantingId, i) => ({
          plantingId,
          bedId: bed.id,
          xInches: 24 + i * 24,
          yInches: 24,
        })),
      },
    });
    expect(placed.status(), await placed.text()).toBe(200);

    await page.goto(`/plants/${plantId}`);
    const fact = (term: string) =>
      page
        .locator('dl.plant-facts dt', { hasText: term })
        .locator('xpath=following-sibling::dd[1]');
    await expect(fact('Seeds per gram')).toHaveText('660–880');
    await expect(fact('Germination')).toHaveText(
      'At least 55% (the US legal minimum for seed sold)',
    );
    await expect(fact('Seed keeps')).toHaveText('3 years stored cool and dry');

    await page.goto(`/gardens/${garden.id}/layout/beds/${bed.id}`);
    const seed = page.getByRole('region', { name: 'Seed to sow' });
    // Two plants at 55% germination: 4 seeds, a pinch at 660 seeds a gram.
    await expect(seed.getByRole('listitem')).toHaveText(`${name}: 2 plants, about 4 seeds (0.1 g)`);
  } finally {
    await db.query(
      `delete from garden_plantings where plant_id in
      (select id from plants where variety_key = $1)`,
      [`e2e:seed-${stamp}`],
    );
    await db.query(`delete from plants where variety_key = $1`, [`e2e:seed-${stamp}`]);
    await db.end();
  }
});

import { test, expect } from '@playwright/test';
import { signedInPage as newUser } from './session';
import { fixturePlace } from './fixture-place';

test('a pest found on a Scout task is recorded on its bed, with what to do about it', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const page = await newUser(browser, `sighting-${Date.now()}@example.com`);
  // Set up through the member's own session: a US property, a bed, potatoes planted today.
  const api = page.context().request;
  const garden = (await (
    await api.post('/api/gardens', { data: { name: 'Sighting plot', place: fixturePlace } })
  ).json()) as { id: string };
  const bed = (await (
    await api.post(`/api/gardens/${garden.id}/beds`, {
      data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
    })
  ).json()) as { id: string };
  const { items } = (await (await api.get('/api/plants?q=Potato&pageSize=100')).json()) as {
    items: Array<{ id: string; commonName: string; cultivar: string | null }>;
  };
  const potato = items.find((p) => p.commonName === 'Potato' && !p.cultivar)!;
  const id = crypto.randomUUID();
  expect(
    (
      await api.post(`/api/gardens/${garden.id}/plantings`, {
        data: { id, plantId: potato.id, bedId: bed.id },
      })
    ).status(),
  ).toBe(201);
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
      placements: [{ plantingId: id, bedId: bed.id, xInches: 24, yInches: 24 }],
    },
  });
  expect(placed.status(), await placed.text()).toBe(200);
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  expect(
    (
      await api.patch(`/api/gardens/${garden.id}/plantings/${id}`, { data: { plantedOn: today } })
    ).ok(),
  ).toBe(true);

  // Found, on the Tasks page, opens the bed with the beetle chosen.
  await page.goto(`/gardens/${garden.id}/reminders`);
  await page.getByRole('link', { name: 'Found Colorado potato beetle in North' }).click();
  await expect(page).toHaveURL(new RegExp(`/beds/${bed.id}\\?pest=colorado-potato-beetle`));
  const form = page.getByRole('form', { name: 'Record a pest' });
  await expect(form.getByRole('combobox', { name: 'Pest', exact: true })).toHaveValue(
    'catalog:colorado-potato-beetle',
  );
  await form.getByLabel('Spreading').check();
  await form.getByLabel('Note').fill('Larvae under the leaves');
  await form.getByRole('button', { name: 'Save sighting' }).click();

  // What to do comes next; the sighting is listed on the bed.
  const seen = page.getByRole('region', { name: 'Pests seen' });
  await expect(seen.getByRole('status')).toContainText('Recorded Colorado potato beetle');
  await expect(seen.getByRole('heading', { name: 'What to do' })).toBeVisible();
  await expect(seen.getByRole('heading', { name: 'Growing practices' }).first()).toBeVisible();
  await seen.getByRole('button', { name: 'Done' }).click();
  await expect(seen).toContainText('Colorado potato beetle · Spreading');
  await expect(seen).toContainText('Larvae under the leaves');

  // A pest the list lacks is added to the property, then recorded.
  await seen.getByRole('button', { name: 'Record a pest' }).click();
  await seen.getByLabel('Find a pest').fill('Earwigs');
  await seen.getByRole('button', { name: 'Not listed? Add it to this property' }).click();
  await expect(seen.getByLabel('Pest name')).toHaveValue('Earwigs');
  await seen.getByRole('button', { name: 'Add pest' }).click();
  await seen.getByRole('button', { name: 'Save sighting' }).click();
  await expect(seen.getByRole('status')).toContainText('Recorded Earwigs');
  await seen.getByRole('button', { name: 'Done' }).click();
  await expect(seen).toContainText('Earwigs · A few');

  // Deleted once confirmed.
  await seen.getByRole('button', { name: /^Delete Earwigs/ }).click();
  await seen.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(seen).not.toContainText('Earwigs');
});

test('a pest seen on a bed last season is noted when the plan puts a crop it attacks there', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const page = await newUser(browser, `last-season-${Date.now()}@example.com`);
  const api = page.context().request;
  const garden = (await (
    await api.post('/api/gardens', { data: { name: 'Last season plot', place: fixturePlace } })
  ).json()) as { id: string };
  const bed = (await (
    await api.post(`/api/gardens/${garden.id}/beds`, {
      data: { id: crypto.randomUUID(), name: 'South', lengthInches: 96, widthInches: 48 },
    })
  ).json()) as { id: string };
  const { items } = (await (await api.get('/api/plants?q=Potato&pageSize=100')).json()) as {
    items: Array<{ id: string; commonName: string; cultivar: string | null }>;
  };
  const potato = items.find((p) => p.commonName === 'Potato' && !p.cultivar)!;
  const id = crypto.randomUUID();
  await api.post(`/api/gardens/${garden.id}/plantings`, {
    data: { id, plantId: potato.id, bedId: bed.id },
  });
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
      placements: [{ plantingId: id, bedId: bed.id, xInches: 24, yInches: 24 }],
    },
  });
  expect(placed.status(), await placed.text()).toBe(200);
  const { seasonYear } = (await (await api.get(`/api/gardens/${garden.id}/layout`)).json()) as {
    seasonYear: number;
  };
  const recorded = await api.post(`/api/gardens/${garden.id}/pest-sightings`, {
    data: {
      bedId: bed.id,
      pest: { source: 'catalog', id: 'colorado-potato-beetle' },
      seenOn: `${seasonYear - 1}-07-15`,
      severity: 'damaging',
    },
  });
  expect(recorded.status(), await recorded.text()).toBe(201);

  await page.goto(`/gardens/${garden.id}/layout/beds/${bed.id}`);
  await expect(
    page.getByText(
      'Potato: Colorado potato beetle seen in this bed last July; protect it early, or grow something else here',
    ),
  ).toBeVisible();
});

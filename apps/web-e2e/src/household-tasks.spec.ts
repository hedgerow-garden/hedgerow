import { test, expect } from '@playwright/test';
import { signedInPage as newUser } from './session';
import { fixturePlace } from './fixture-place';

test('a bed looked after by one member is labelled, and what they do shows as Recently done (#306)', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `household-owner-${stamp}@example.com`);
  const friendEmail = `household-friend-${stamp}@example.com`;
  const friend = await newUser(browser, friendEmail);
  // Set up through the owner's session: a US property, a bed, potatoes planted today.
  const api = owner.context().request;
  const garden = (await (
    await api.post('/api/gardens', { data: { name: 'Household plot', place: fixturePlace } })
  ).json()) as { id: string };
  const bed = (await (
    await api.post(`/api/gardens/${garden.id}/beds`, {
      data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
    })
  ).json()) as { id: string };
  const { items } = (await (await api.get('/api/plants?q=Potato&pageSize=20')).json()) as {
    items: Array<{ id: string; commonName: string; cultivar: string | null }>;
  };
  const potato = items.find((p) => p.commonName === 'Potato' && !p.cultivar)!;
  const today = await owner.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const planted = await api.post(`/api/gardens/${garden.id}/plantings`, {
    data: { id: crypto.randomUUID(), plantId: potato.id, bedId: bed.id, plantedOn: today },
  });
  expect(planted.status(), await planted.text()).toBe(201);
  const invited = await api.post(`/api/gardens/${garden.id}/members`, {
    data: { email: friendEmail, role: 'collaborator' },
  });
  expect(invited.status(), await invited.text()).toBe(201);
  const friendMember = (await invited.json()) as {
    userId: string;
    email: string;
    displayName: string | null;
  };
  const friendName = friendMember.displayName || friendMember.email;

  // The owner gives the bed to the friend on the Tasks page.
  await owner.goto(`/gardens/${garden.id}/reminders`);
  const lookedAfterBy = owner.getByLabel('Looked after by');
  await expect(lookedAfterBy).toHaveValue('');
  await lookedAfterBy.selectOption(friendMember.userId);
  await expect(lookedAfterBy).toHaveValue(friendMember.userId);

  // Everyone still sees the bed's task on Today, labelled with who looks after it.
  await owner.goto('/today');
  const task = owner.locator('li.row').filter({ hasText: 'Scout for' });
  await expect(task).toContainText(`Looked after by ${friendName}`);

  // The friend does it; the owner sees it done, and by whom.
  await friend.goto('/today');
  await friend.getByRole('button', { name: /^Done: Scout for / }).click();
  await expect(friend.getByRole('button', { name: /^Done: Scout for / })).toHaveCount(0);
  await owner.goto(`/gardens/${garden.id}/reminders`);
  const done = owner.locator('.done-tasks tbody tr');
  await expect(done).toHaveCount(1);
  await expect(done).toContainText('Scouted for pests');
  await expect(done).toContainText('North');
  await expect(done).toContainText(friendName);
});

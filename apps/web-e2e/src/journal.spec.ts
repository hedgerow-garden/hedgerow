import { test, expect } from '@playwright/test';
import { signedInPage as newUser } from './session';
import { fixturePlace } from './fixture-place';

/** A 1×1 PNG, as a phone's camera roll would offer a photo. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('a member writes a dated note with a photo, and a viewer reads it (#305)', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const owner = await newUser(browser, `journal-owner-${stamp}@example.com`);
  const viewerEmail = `journal-viewer-${stamp}@example.com`;
  const viewer = await newUser(browser, viewerEmail);
  const api = owner.context().request;
  const garden = (await (
    await api.post('/api/gardens', { data: { name: 'Journal plot', place: fixturePlace } })
  ).json()) as { id: string };
  const bed = await api.post(`/api/gardens/${garden.id}/beds`, {
    data: { id: crypto.randomUUID(), name: 'North', lengthInches: 96, widthInches: 48 },
  });
  expect(bed.status(), await bed.text()).toBe(201);
  const shared = await api.post(`/api/gardens/${garden.id}/members`, {
    data: { email: viewerEmail, role: 'viewer' },
  });
  expect(shared.status(), await shared.text()).toBe(201);

  // The owner reaches the journal from the property's menu and writes in it.
  await owner.goto(`/gardens/${garden.id}/reminders`);
  await owner.getByRole('link', { name: 'Journal' }).first().click();
  await expect(owner.getByRole('heading', { name: 'Journal' })).toBeVisible();
  await expect(owner.getByText('Nothing written yet.')).toBeVisible();
  const form = owner.getByRole('form', { name: 'Write in the journal' });
  await form.getByLabel('Bed').selectOption({ label: 'North' });
  await form.getByLabel('Note').fill('Netted the brassicas against pigeons.');
  await form
    .getByLabel('Photos')
    .setInputFiles({ name: 'net.png', mimeType: 'image/png', buffer: PNG });
  await form.getByRole('button', { name: 'Save entry' }).click();

  const line = owner.locator('.journal-line').filter({ hasText: 'Netted the brassicas' });
  await expect(line).toContainText('North');
  // The photo was shrunk to a JPEG on the device and comes back from the server.
  const photo = line.getByRole('img', { name: /^Photo 1 from / });
  await expect(photo).toHaveJSProperty('naturalWidth', 1);
  await expect(form.getByLabel('Note')).toHaveValue('');

  // A viewer reads it, photo and all, and is offered nothing to change.
  await viewer.goto(`/gardens/${garden.id}/journal`);
  const seen = viewer.locator('.journal-line').filter({ hasText: 'Netted the brassicas' });
  await expect(seen.getByRole('img', { name: /^Photo 1 from / })).toHaveJSProperty(
    'naturalWidth',
    1,
  );
  await expect(viewer.getByRole('form', { name: 'Write in the journal' })).toHaveCount(0);
  await expect(seen.getByRole('button')).toHaveCount(0);

  // The owner changes the note, then deletes the photo and the entry.
  await line.getByRole('button', { name: 'Edit' }).click();
  // While edited, the note is in a text box, so the line no longer reads it.
  const editor = owner.getByRole('form', { name: 'Change the note' });
  await editor.getByLabel('Note').fill('Netted the brassicas; pigeons gone.');
  await editor.getByRole('button', { name: 'Save' }).click();
  const changed = owner.locator('.journal-line').filter({ hasText: 'pigeons gone' });
  await expect(changed).toBeVisible();
  await changed.getByRole('button', { name: /^Delete photo 1 from / }).click();
  await expect(changed.getByRole('img')).toHaveCount(0);
  await changed.getByRole('button', { name: /^Delete the entry from / }).click();
  await expect(owner.getByText('Nothing written yet.')).toBeVisible();
});

test('a note written with no connection waits on the device and is sent once it returns (#542)', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const owner = await newUser(browser, `journal-offline-${stamp}@example.com`);
  const api = owner.context().request;
  const garden = (await (
    await api.post('/api/gardens', { data: { name: 'Offline journal', place: fixturePlace } })
  ).json()) as { id: string };
  const bed = await api.post(`/api/gardens/${garden.id}/beds`, {
    data: { id: crypto.randomUUID(), name: 'Squash patch', lengthInches: 96, widthInches: 48 },
  });
  expect(bed.status(), await bed.text()).toBe(201);

  await owner.goto(`/gardens/${garden.id}/journal`);
  await expect(owner.getByText('Nothing written yet.')).toBeVisible();

  await owner.context().setOffline(true);
  const form = owner.getByRole('form', { name: 'Write in the journal' });
  await form.getByLabel('Bed').selectOption({ label: 'Squash patch' });
  await form.getByLabel('Note').fill('First frost on the squash.');
  await form.getByRole('button', { name: 'Save entry' }).click();

  await expect(owner.getByText(/the note waits on this device/)).toBeVisible();
  const waiting = owner.getByRole('list', { name: 'Notes waiting to send' });
  await expect(waiting).toContainText('Squash patch');
  await expect(waiting).toContainText('First frost on the squash.');
  await expect(waiting).toContainText('Sent when you are online.');
  await expect(owner.getByText('Connect to read the journal.')).toBeVisible();
  await expect(form.getByLabel('Photos')).toBeDisabled();
  await expect(form.getByLabel('Note')).toHaveValue('');

  // Back online, the page sends the note and shows it in the journal.
  await owner.context().setOffline(false);
  const line = owner.locator('.journal-line').filter({ hasText: 'First frost on the squash.' });
  await expect(waiting).toHaveCount(0);
  await expect(line).toContainText('Squash patch');
  await expect(line).toHaveCount(1);

  const listed = await api.get(`/api/gardens/${garden.id}/journal`);
  expect(listed.status(), await listed.text()).toBe(200);
  const { entries } = (await listed.json()) as { entries: Array<{ note: string }> };
  expect(entries.map((e) => e.note)).toEqual(['First frost on the squash.']);
});

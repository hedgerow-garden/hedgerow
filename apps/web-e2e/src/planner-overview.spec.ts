import { test, expect } from '@playwright/test';
import {
  addTransplant,
  createSizedBed,
  inviteViewer,
  newUser,
  openOverview,
  saveLayout,
  confirmFixtureAddress,
  openAdd,
} from './planner-helpers';

test('planner overview: beds, areas, labels, no planting drag', async ({ browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `planner-ov-owner-${stamp}@example.com`);
  const viewer = await newUser(browser, `planner-ov-viewer-${stamp}@example.com`);

  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Planner overview');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Planner overview/ }).click();
  await openOverview(owner);
  await createSizedBed(owner, 'North');
  await saveLayout(owner);

  await owner.getByRole('link', { name: 'Transplants' }).click();
  await addTransplant(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Plan', exact: true }).click();
  await owner.getByRole('button', { name: 'Open bed North' }).click();
  await expect(owner.getByRole('heading', { name: 'Bed View' })).toBeVisible();
  await owner
    .getByLabel('Waiting transplants')
    .getByRole('button', { name: 'Tomato (Cherry)' })
    .dragTo(owner.locator('[data-bed-name="North"]'));
  await saveLayout(owner);
  await owner.getByRole('link', { name: 'Back to overview' }).click();

  const plan = owner.getByLabel('Garden plan');
  await expect(plan).toContainText('North');
  await expect(plan).toContainText('Tomato'); // the overview names crops, not varieties
  await expect(owner.getByLabel('Waiting transplants')).toHaveCount(0);
  await expect(owner.locator('.layout-plant')).toHaveCount(0);
  await expect(owner.getByRole('button', { name: 'Place planting' })).toHaveCount(0);

  await openAdd(owner, 'Add walkway');
  await owner.getByPlaceholder('Walkway name').fill('Path');
  await owner.locator('input[name="newWalkwayLength"]').fill('4');
  await owner.locator('input[name="newWalkwayWidth"]').fill('2');
  await owner.getByRole('button', { name: 'Create walkway' }).click();
  await expect(owner.locator('[data-walkway-name="Path"]')).toBeVisible();
  await expect(plan).toContainText('Path');
  await saveLayout(owner);

  await inviteViewer(owner, `planner-ov-viewer-${stamp}@example.com`);
  await viewer.goto('/gardens');
  await viewer.getByRole('link', { name: /Planner overview/ }).click();
  await openOverview(viewer);
  await expect(viewer.locator('[data-bed-name="North"]')).toBeVisible();
  await expect(viewer.getByLabel('Garden plan')).toContainText('Tomato'); // the overview names crops, not varieties
  await expect(viewer.getByRole('button', { name: 'Create bed' })).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('planner overview: transplants with no beds stay off the map until a bed exists', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const owner = await newUser(browser, `planner-ov-empty-${Date.now()}@example.com`);
  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Empty overview');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Empty overview/ }).click();
  await openOverview(owner);
  await owner.getByRole('link', { name: 'Transplants' }).click();
  await addTransplant(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(owner.locator('[data-bed-name]')).toHaveCount(0);
  await expect(owner.getByLabel('Waiting transplants')).toHaveCount(0);

  await createSizedBed(owner, 'First');
  await saveLayout(owner);
  await owner.getByRole('button', { name: 'Open bed First' }).click();
  await expect(
    owner.getByLabel('Waiting transplants').getByRole('button', { name: 'Tomato (Cherry)' }),
  ).toBeVisible();
});

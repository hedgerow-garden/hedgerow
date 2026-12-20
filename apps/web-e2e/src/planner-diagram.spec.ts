import { test, expect } from '@playwright/test';
import {
  addTransplant,
  createSizedBed,
  newUser,
  openOverview,
  saveLayout,
  confirmFixtureAddress,
  openAdd,
} from './planner-helpers';

test('planner diagram: names, distinct walkways, grid in Bed View, no in-bed marks on Overview', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const owner = await newUser(browser, `planner-diagram-${Date.now()}@example.com`);
  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Planner diagram');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Planner diagram/ }).click();
  await openOverview(owner);
  await createSizedBed(owner, 'Raised bed 1');
  await openAdd(owner, 'Add walkway');
  await owner.getByPlaceholder('Walkway name').fill('Path');
  await owner.locator('input[name="newWalkwayLength"]').fill('4');
  await owner.locator('input[name="newWalkwayWidth"]').fill('2');
  await owner.getByRole('button', { name: 'Create walkway' }).click();
  await saveLayout(owner);

  const overview = owner.getByLabel('Garden plan');
  await expect(overview).toContainText('Raised bed 1');
  await expect(overview).toContainText('Path');
  await expect(owner.locator('.layout-walkway')).toBeVisible();
  await expect(owner.locator('.layout-grid')).toHaveCount(0);
  await expect(owner.locator('.layout-plant')).toHaveCount(0);

  await owner.getByRole('link', { name: 'Transplants' }).click();
  await addTransplant(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Plan', exact: true }).click();
  await owner.getByRole('button', { name: 'Open bed Raised bed 1' }).click();
  await owner
    .getByLabel('Waiting transplants')
    .getByRole('button', { name: 'Tomato (Cherry)' })
    .dragTo(owner.locator('[data-bed-name="Raised bed 1"]'));
  await saveLayout(owner);
  await expect(owner.getByRole('img', { name: 'Tomato (Cherry)' })).toBeVisible();
  await expect(owner.getByLabel('Bed plan').locator('.layout-plant-label')).toBeVisible();
  await expect(owner.locator('.layout-grid')).not.toHaveCount(0);
  await owner.getByRole('link', { name: 'Back to overview' }).click();
  await expect(owner.getByLabel('Garden plan')).toContainText('Tomato'); // the overview names crops, not varieties
  await expect(owner.locator('.layout-plant')).toHaveCount(0);
});

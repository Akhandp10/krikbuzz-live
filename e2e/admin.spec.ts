import { expect, signUp, test } from './helpers.js';

const email = process.env.CONTRACT_ADMIN_EMAIL;
const password = process.env.CONTRACT_ADMIN_PASSWORD;

test('a fan never sees the simulator controls', async ({ page }) => {
  await page.goto('/match/kites-falcons');
  await page.getByRole('button', { name: 'Log in' }).click();
  await signUp(page, 'Fan');
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Simulator' })).toHaveCount(0);
});

test('an admin starts and pauses a match, and the demo cannot be paused', async ({ page }) => {
  test.skip(!email || !password, 'needs CONTRACT_ADMIN_EMAIL and CONTRACT_ADMIN_PASSWORD');
  await page.goto('/match/kites-falcons');
  await page.getByRole('button', { name: 'Log in' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'I have an account' }).click();
  await dialog.getByLabel('Email').fill(email!);
  await dialog.getByLabel('Password').fill(password!);
  await dialog.getByRole('button', { name: 'Log in' }).click();

  const panel = page.getByRole('region', { name: 'Simulator' });
  await panel.getByRole('button', { name: 'Start' }).click();
  await expect(panel.getByRole('status')).toHaveText('The match is running.');
  await expect(page.locator('[data-seq]').first()).toBeVisible();
  await expect(page.getByTestId('live-status')).toHaveText('Live');
  await panel.getByRole('button', { name: 'Pause' }).click();
  await expect(panel.getByRole('status')).toHaveText('The match is paused.');

  await page.getByRole('link', { name: /KCO v MME/ }).click();
  await expect(panel).toContainText('cannot be paused');
  await expect(panel.getByRole('button')).toHaveCount(0);
});

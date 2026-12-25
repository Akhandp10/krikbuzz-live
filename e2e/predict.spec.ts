import { expect, test } from '@playwright/test';

test('tapping a bucket asks for an account, then saves that same pick and scores it', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Predict' }).click();
  // Any open over will do. Which one is open changes as the demo plays.
  const bucket = page.getByRole('button', { name: /^6–10 runs in over/ }).first();
  await bucket.click();

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Asha');
  await dialog.getByLabel('Email').fill(`e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
  await dialog.getByLabel('Password').fill('a-good-password');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByText('Your pick is in: 6–10 runs')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Predict' }).click();
  // The pick survives a reload, and gets points once its over is finished (at most two overs away).
  await expect(page.getByText(/Your pick is in|You said 6–10/).first()).toBeVisible();
  await expect(page.getByText(/You said 6–10 · \d+ runs/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Asha (you)')).toBeVisible();
});

test('login errors are shown in the dialog, and Escape closes it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Log in' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'I have an account' }).click();
  await dialog.getByLabel('Email').fill('nobody@example.com');
  await dialog.getByLabel('Password').fill('wrong-password');
  await dialog.getByRole('button', { name: 'Log in' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Email or password is incorrect.');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

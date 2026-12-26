import { expect, signUp, test, waitForOpenOver } from './helpers.js';

test('tapping a bucket asks for an account, then saves that same pick and scores it', async ({ page }) => {
  test.setTimeout(130_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Predict' }).click();
  await waitForOpenOver(page);
  // Any open over will do. Which one is open changes as the demo plays.
  const bucket = page.getByRole('button', { name: /^6–10 runs in over/ }).first();
  await bucket.click();

  await signUp(page, 'Asha');

  await expect(page.getByText('Your pick is in: 6–10 runs')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Predict' }).click();
  // The pick survives a reload, and gets points once its over is finished (at most two overs away).
  await expect(page.getByText(/Your pick is in|You said 6–10/).first()).toBeVisible();
  await expect(page.getByText(/You said 6–10 · \d+ runs/)).toBeVisible({ timeout: 60_000 });
  // The points of this pick are in the fan's own total. The leaderboard shows only the best ten, who
  // may all be others.
  const points = Number(/\+(\d+)/.exec(await page.getByRole('listitem').filter({ hasText: 'You said 6–10' }).first().innerText())![1]);
  await expect(page.getByRole('heading', { name: `Your picks ${points} points` })).toBeVisible();
  await expect(page.getByRole('table').getByRole('row').nth(1)).toBeVisible();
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

test('a pick is shown even if the list of picks was requested before it was saved', async ({ page }) => {
  test.setTimeout(80_000);
  // Right after login the list is loaded while the pick is being saved. Hold back that first, still
  // empty answer, so that it arrives last.
  let first = true;
  let listRead = () => {};
  const wasRead = new Promise<void>((resolve) => (listRead = resolve));
  await page.route('**/predictions/me', async (route) => {
    if (!first) return route.continue();
    first = false;
    const early = await route.fetch();
    listRead();
    await page.waitForTimeout(1_500);
    await route.fulfill({ response: early }).catch(() => {}); // The page may have cancelled it.
  });
  await page.route('**/api/matches/demo/predictions', async (route) => {
    await wasRead;
    await route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Predict' }).click();
  await waitForOpenOver(page);
  await page.getByRole('button', { name: /^6–10 runs in over/ }).first().click();
  await signUp(page, 'Asha');
  await page.waitForTimeout(2_000);
  await expect(page.getByText(/Your pick is in: 6–10|You said 6–10/).first()).toBeVisible({ timeout: 5_000 });
});

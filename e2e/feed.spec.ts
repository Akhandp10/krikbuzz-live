import { expect, test } from './helpers.js';

test('overs collapse and open, also by keyboard, and keep their recap', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const over = page.getByRole('button', { name: /KCO, over 17/ });
  const ball = page.locator('[data-seq]').filter({ hasText: '16.6' });
  await expect(ball).toBeVisible();
  await expect(page.getByTestId('recap').first()).toHaveText(/^Over recap: 12 runs, 1 four, 1 six\. Pranav Ahluwalia has 1\/34\.$/);
  await over.click();
  await expect(over).toHaveAttribute('aria-expanded', 'false');
  await expect(ball).toBeHidden();
  await expect(page.getByTestId('recap').nth(1)).toBeVisible();
  await over.press('Enter');
  await expect(ball).toBeVisible();
});

test('filters show only what they say, and an empty one explains itself', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const rows = page.locator('[data-seq]');
  await expect(rows).toHaveCount(60);
  await page.getByRole('button', { name: 'Boundaries' }).click();
  await expect.poll(() => rows.count()).toBeLessThan(30);
  for (const text of await rows.allInnerTexts()) expect(text).toMatch(/four|six/i);
  await page.getByRole('button', { name: 'Wickets' }).click();
  await expect(page.getByText('No wickets in the balls loaded so far').or(rows.first())).toBeVisible();
  await page.getByRole('button', { name: 'AI lines' }).click();
  await expect(page.getByText('No AI lines in the balls loaded so far')).toBeVisible();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(rows).toHaveCount(60);
});

test('the header of the over being read stays below the small scoreboard', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const row = page.locator('[data-seq]').filter({ hasText: '15.3' });
  await row.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200));
  const header = page.getByRole('heading', { name: /KCO, over 16/ });
  await expect(header).toBeInViewport();
  // The small scoreboard slides in, so give it a moment.
  await expect
    .poll(async () => {
      const [mini, box] = [await page.getByTestId('mini-score').boundingBox(), await header.boundingBox()];
      return Math.abs(box!.y - (mini!.y + mini!.height));
    })
    .toBeLessThan(3);
});

test('the scorecard switches innings and shows the partnership only while someone is batting', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  await page.getByRole('button', { name: 'Scorecard' }).click();
  await expect(page.getByRole('table', { name: 'Konark Comets batting' })).toBeVisible();
  await expect(page.getByText('Current partnership')).toHaveCount(0);
  await page.getByRole('group', { name: 'Innings' }).getByRole('button', { name: /THF 148\/9/ }).click();
  await expect(page.getByRole('table', { name: 'Thar Falcons batting' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fall of wickets' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fall of wickets' }).locator('+ ol').getByRole('listitem')).toHaveCount(9);
});

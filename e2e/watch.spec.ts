import type { Page, WebSocketRoute } from '@playwright/test';
import { expect, test } from './helpers.js';

const status = (page: Page) => page.getByTestId('live-status');
const isLive = (page: Page) => expect(status(page)).toHaveAttribute('data-status', 'live');
/** Balls on screen, newest first. */
const seqs = (page: Page) =>
  page.locator('[data-seq]').evaluateAll((rows) => rows.map((r) => Number(r.getAttribute('data-seq'))));
const newest = async (page: Page) => (await seqs(page))[0] ?? 0;

async function expectNoHoles(page: Page) {
  const shown = await seqs(page);
  expect(shown.length).toBeGreaterThan(0);
  expect(shown).toEqual(shown.map((_, i) => shown[0]! - i));
}

test('watch without an account: score, feed and new balls, with a clean console', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/');
  await isLive(page);
  const before = await newest(page);
  await expect.poll(() => newest(page)).toBeGreaterThan(before + 1);
  await expectNoHoles(page);
  await expect(page.getByTestId('runs')).toHaveText(/^\d+$/);
  expect(problems).toEqual([]);
});

test('a cut connection reconnects and shows every missed ball', async ({ page }) => {
  let socket: WebSocketRoute | undefined;
  let blocked = false;
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    if (blocked) return void ws.close();
    socket = ws;
    ws.connectToServer();
  });
  await page.goto('/');
  await isLive(page);
  const before = await newest(page);

  // Everything is gone, not only the socket: otherwise the balls would come over REST.
  blocked = true;
  await page.route('**/api/**', (r) => r.abort());
  await socket!.close();
  await expect(status(page)).toContainText('Reconnecting');
  await page.waitForTimeout(6_000); // At least two balls are bowled meanwhile.
  expect(await newest(page)).toBe(before);

  blocked = false;
  await page.unroute('**/api/**');
  await isLive(page);
  expect(await newest(page)).toBeGreaterThan(before + 1);
  await expectNoHoles(page);
});

test('going offline says so and keeps the score; coming back recovers', async ({ page, context }) => {
  await page.goto('/');
  await isLive(page);
  const before = await newest(page);
  await context.setOffline(true);
  await expect(status(page)).toContainText('Reconnecting');
  await expect(page.getByTestId('runs')).toBeVisible();
  await page.waitForTimeout(6_000);
  await context.setOffline(false);
  await isLive(page);
  await expect.poll(() => newest(page)).toBeGreaterThan(before + 1);
  await expectNoHoles(page);
});

test('scrolling down holds the list and offers the new balls', async ({ page }) => {
  await page.goto('/match/demo');
  await isLive(page);
  // Needs enough history to scroll.
  await expect.poll(async () => (await seqs(page)).length, { timeout: 30_000 }).toBeGreaterThan(12);
  // Past the top of the feed, which starts below the scoreboard.
  await page.getByTestId('feed').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + 200));
  const button = page.getByRole('button', { name: /new ball/ });
  await expect(button).toBeVisible();
  const held = await newest(page);
  await page.waitForTimeout(3_000);
  expect(await newest(page)).toBe(held);
  await button.click();
  await expect.poll(() => newest(page)).toBeGreaterThan(held);
  await expect(button).toBeHidden();
});

test('scorecard tab, match switching by keyboard, and an unknown match', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Scorecard' }).click();
  await expect(page.getByRole('table', { name: /batting/ }).first()).toBeVisible();

  const finished = page.getByRole('link', { name: /THF v KCO/ });
  await finished.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/match\/falcons-comets$/);
  await expect(status(page)).toHaveText('Finished');
  await page.goBack();
  await expect(status(page)).toHaveText('Live');

  await page.goto('/match/kites-falcons');
  await expect(page.getByText('No ball has been bowled yet.')).toBeVisible();
  await page.goto('/match/nope');
  await expect(page.getByText('This match does not exist')).toBeVisible();
});

test('a failed first load explains itself and recovers', async ({ page }) => {
  await page.route('**/api/matches/demo', (r) => r.abort());
  await page.goto('/');
  await expect(page.getByText('The match did not load')).toBeVisible();
  await page.unroute('**/api/matches/demo');
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await isLive(page);
});

test('nothing overflows sideways at 360px, on either tab', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  await isLive(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Scorecard' }).click();
  await expect(page.getByRole('table').first()).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('with WebSockets blocked the match goes on over REST, and returns to the socket when it can', async ({ page }) => {
  test.setTimeout(80_000);
  let blocked = true;
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    if (blocked) void ws.close();
    else ws.connectToServer();
  });
  await page.goto('/');
  await expect(status(page)).toHaveText('Live (slower connection)', { timeout: 20_000 });
  const before = await newest(page);
  await expect.poll(() => newest(page), { timeout: 15_000 }).toBeGreaterThan(before + 1);
  await expectNoHoles(page);

  blocked = false;
  await expect(status(page)).toHaveText('Live', { timeout: 30_000 });
  const back = await newest(page);
  await expect.poll(() => newest(page)).toBeGreaterThan(back);
  await expectNoHoles(page);
});

import type { Page, WebSocketRoute } from '@playwright/test';
import { expect, test } from './helpers.js';

const status = (page: Page) => page.getByTestId('live-status');
const isLive = (page: Page) => expect(status(page)).toHaveAttribute('data-status', 'live');
/** Balls of the over on screen, newest first. */
const seqs = (page: Page) =>
  page.locator('[data-current] [data-seq]').evaluateAll((rows) => rows.map((r) => Number(r.getAttribute('data-seq'))));
const newest = async (page: Page) => (await seqs(page))[0] ?? 0;

/** Goes through every over of this innings: together they have to be one row of numbers without a gap. */
async function expectNoHoles(page: Page) {
  const overs = page.getByTestId('over-chart').getByRole('button');
  const shown: number[] = [];
  for (const over of await overs.evaluateAll((els) => els.map((el) => el.getAttribute('data-over')))) {
    await page.locator(`[data-testid=over-chart] [data-over="${over}"]`).click();
    await expect(page.locator('[data-current]')).toHaveAttribute('aria-label', `Balls of over ${over}`);
    shown.push(...(await seqs(page)).reverse());
  }
  expect(shown.length).toBeGreaterThan(0);
  expect(shown).toEqual(shown.map((_, i) => shown[0]! + i));
  const back = page.getByRole('button', { name: 'Back to live' });
  if (await back.isVisible()) await back.click();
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

test('on a slow connection the score never runs backwards, and early taps are not lost', async ({ page }) => {
  // The missed balls come one by one, as on a phone far away from the server.
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    const server = ws.connectToServer();
    let last = Promise.resolve();
    server.onMessage((m) => (last = last.then(() => new Promise((r) => setTimeout(r, 25)).then(() => ws.send(m)))));
  });
  await page.addInitScript(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => {
      const runs = document.querySelector('[data-testid=runs]')?.textContent;
      if (runs) seen.add(runs);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/match/falcons-comets');
  await page.getByRole('group', { name: 'Innings' }).getByRole('button', { name: /THF/ }).click();
  await expect(status(page)).toHaveAttribute('data-status', 'catching-up');
  await expect(status(page)).toHaveText('Finished');
  await expect(page.getByRole('table', { name: 'Thar Falcons batting' })).toBeVisible();
  await expect(page.getByTestId('over-title')).toContainText('Over 20');
  expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])).toEqual(['152']);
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

for (const [width, height, oneScreen] of [[360, 740, false], [768, 1024, false], [720, 450, false], [1280, 720, true], [1440, 900, true]] as const) {
  test(`at ${width}x${height} nothing overflows, and the page ${oneScreen ? 'fits one screen' : 'scrolls'}`, async ({ page }) => {
    await page.setViewportSize({ width, height }); // 720x450 is 1440x900 zoomed to 200%.
    await page.goto('/match/falcons-comets');
    await expect(status(page)).toHaveText('Finished');
    for (const tab of ['Scorecard', 'Predict', 'Chat', 'Ask']) {
      await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: tab }).click();
      await page.waitForTimeout(250);
      const over = await page.evaluate(() => ({ x: document.documentElement.scrollWidth - innerWidth, y: document.documentElement.scrollHeight - innerHeight }));
      expect(over.x, tab).toBeLessThanOrEqual(0);
      if (oneScreen) expect(over.y, tab).toBe(0);
    }
    // Whatever does not fit has to be reachable by scrolling the page.
    if (!oneScreen) {
      const end = page.getByRole('button', { name: 'Ask', exact: true }).last();
      await end.scrollIntoViewIfNeeded();
      await expect(end).toBeInViewport();
    }
  });
}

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

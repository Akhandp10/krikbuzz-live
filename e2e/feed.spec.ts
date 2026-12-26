import type { Page } from '@playwright/test';
import { expect, test } from './helpers.js';

const FINISHED = '/match/falcons-comets';
const title = (page: Page) => page.getByTestId('over-title');
const previous = (page: Page) => page.getByRole('button', { name: 'Previous over' });
const next = (page: Page) => page.getByRole('button', { name: 'Next over' });
const back = (page: Page) => page.getByRole('button', { name: 'Back to live' });
const chart = (page: Page) => page.getByTestId('over-chart');
const pane = (page: Page) => page.locator('[data-testid=over-slider] [data-current]');

/** Title, chart and balls have to show the same over, and only one of them once the slide is over. */
async function expectOver(page: Page, over: number) {
  await expect(title(page)).toContainText(new RegExp(`^Over ${over}·`));
  await expect(chart(page).locator('[aria-pressed=true]')).toHaveAttribute('data-over', String(over));
  await expect(pane(page)).toHaveAttribute('aria-label', `Balls of over ${over}`);
  await expect(page.locator('[data-testid=over-slider] > div')).toHaveCount(1);
  for (const text of await pane(page).locator('[data-seq]').allInnerTexts()) expect(text).toContain(`${over - 1}.`);
}

/** Real touches in Chromium. WebKit has no way to send them, so there the page gets the pointer events. */
async function swipe(page: Page, browserName: string, dx: number, dy = 0) {
  const box = (await pane(page).boundingBox())!;
  const x = box.x + box.width / 2 - dx / 2;
  const y = box.y + 60;
  const steps = Array.from({ length: 9 }, (_, i) => ({ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }));
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [steps[0]!]);
    for (const step of steps.slice(1)) {
      await touch('touchMove', [step]);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd', []);
  } else {
    await pane(page).evaluate((el, points) => {
      const send = (type: string, p: { x: number; y: number }) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, isPrimary: true, pointerType: 'touch', clientX: p.x, clientY: p.y }));
      send('pointerdown', points[0]!);
      for (const p of points.slice(1)) send('pointermove', p);
      send('pointerup', points.at(-1)!);
    }, steps);
  }
}

test('the buttons go from over to over, stop at both ends, and the new over is spoken', async ({ page }) => {
  await page.goto(FINISHED);
  await expectOver(page, 18);
  await expect(next(page)).toBeDisabled();
  await expect(page.getByTestId('recap')).toHaveText('Over recap: 12 runs, 1 four, 1 six. Pranav Ahluwalia has 1/34.');
  await previous(page).click();
  await expectOver(page, 17);
  await expect(page.getByTestId('over-spoken')).toHaveText(/^Over 17, .+, \d+ runs?, \d+\/\d+$/);
  await next(page).click();
  await expectOver(page, 18);
  await chart(page).getByRole('button', { name: /^Over 1:/ }).click();
  await expectOver(page, 1);
  await expect(previous(page)).toBeDisabled();
});

test('a click on a bar and the arrow keys change the over', async ({ page }) => {
  await page.goto(FINISHED);
  await expectOver(page, 18);
  await chart(page).getByRole('button', { name: /^Over 9:/ }).click();
  await expectOver(page, 9);
  await pane(page).focus();
  await page.keyboard.press('ArrowLeft');
  await expectOver(page, 8);
  // The focus moves on with the over, so the next key works too.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expectOver(page, 10);
  await expect(pane(page)).toBeFocused();
});

test('swiping changes the over, a short pull does not, and up and down still scrolls', async ({ page, browserName }) => {
  await page.goto(FINISHED);
  await expectOver(page, 18);
  await pane(page).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200));
  await swipe(page, browserName, 200);
  await expectOver(page, 17);
  await swipe(page, browserName, -200);
  await expectOver(page, 18);
  await swipe(page, browserName, -200); // There is no newer over.
  await expectOver(page, 18);
  await swipe(page, browserName, 40);
  await page.waitForTimeout(300);
  await expectOver(page, 18);
  if (browserName === 'chromium') {
    const before = await page.evaluate(() => window.scrollY);
    await swipe(page, browserName, 20, 150);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(before - 80);
    await expectOver(page, 18);
  }
});

test('an older over stays while play goes on, until "Back to live"', async ({ page }) => {
  await page.goto('/');
  await expect(previous(page)).toBeEnabled({ timeout: 30_000 }); // Not in the first over of an innings.
  await expect(back(page)).toHaveCount(0);
  await previous(page).click();
  await expect(back(page)).toBeVisible();
  const chosen = await title(page).innerText();
  const runs = page.getByTestId('this-over');
  const before = await runs.innerHTML();
  await expect.poll(() => runs.innerHTML()).not.toBe(before);
  await page.waitForTimeout(3_000);
  await expect(title(page)).toHaveText(chosen.replace(/\n/g, ''));
  await back(page).click();
  await expect(back(page)).toHaveCount(0);
  await expect(title(page)).not.toHaveText(chosen.replace(/\n/g, ''));
});

test('a new ball does not move what is being read', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 580 }); // Low, so that the list scrolls inside the panel.
  await page.goto('/');
  const rows = pane(page).locator('[data-seq]');
  const room = () => pane(page).evaluate((el) => el.scrollHeight - el.clientHeight);
  // Some balls to scroll, and more to come in this over.
  await expect
    .poll(async () => (await room()) > 10 && (await page.locator('[data-testid=this-over] > li[aria-hidden]').count()) > 0, { timeout: 40_000, intervals: [100] })
    .toBe(true);
  await pane(page).evaluate((el) => (el.scrollTop = 10));
  const seq = await rows.nth(1).getAttribute('data-seq');
  const row = page.locator(`[data-seq="${seq}"]`);
  // The over may have ended in between. Then there is nothing to measure, so look before going on.
  expect(await pane(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(4);
  const count = await rows.count();
  const y = (await row.boundingBox())!.y;
  await expect.poll(() => rows.count()).toBeGreaterThan(count);
  expect(Math.abs((await row.boundingBox())!.y - y)).toBeLessThan(3);
});

test('bars stay where they are when the older overs arrive', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/balls?since=*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(FINISHED);
  const bar = chart(page).locator('[data-over="12"]');
  await expect(page.getByTestId('live-status')).toHaveText('Finished');
  // Only sideways: the panel itself fades in with a small move up.
  const place = async () => {
    const { x, width } = (await bar.boundingBox())!;
    return { x, width };
  };
  const before = await place();
  expect(await chart(page).getByRole('button').count()).toBeLessThan(18);
  release();
  await expect(chart(page).getByRole('button')).toHaveCount(18);
  expect(await place()).toEqual(before);
});

test('with reduced motion the over changes without sliding', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(FINISHED);
  await expectOver(page, 18);
  await previous(page).click();
  expect(await pane(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  await expectOver(page, 17);
});

for (const [width, height] of [[1280, 640], [1280, 720], [1440, 900]] as const) {
  test(`at ${width}x${height} the page does not scroll and six balls fit`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(FINISHED);
    await chart(page).getByRole('button', { name: /^Over 10:/ }).click();
    await expectOver(page, 10);
    await expect(pane(page).locator('[data-seq]')).toHaveCount(6);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
    const { hidden, bottom } = await pane(page).evaluate((el) => ({ hidden: el.scrollHeight - el.clientHeight, bottom: el.getBoundingClientRect().bottom }));
    expect(hidden).toBe(0);
    expect(bottom).toBeLessThanOrEqual(height);
  });
}

test('filters show only what they say, their highlight moves, and an empty one explains itself', async ({ page }) => {
  await page.goto(FINISHED);
  const rows = page.locator('[data-seq]');
  const highlight = page.getByTestId('filter-highlight');
  const under = async (name: string) => {
    const button = page.getByRole('button', { name, exact: true });
    await button.click();
    await expect
      .poll(async () => Math.abs((await highlight.boundingBox())!.x - (await button.boundingBox())!.x))
      .toBeLessThan(2);
  };
  await expectOver(page, 18);
  await under('Boundaries');
  await expect.poll(() => rows.count()).toBeGreaterThan(6);
  for (const text of await rows.allInnerTexts()) expect(text).toMatch(/four|six/i);
  await under('Wickets');
  await expect(rows).toHaveCount(2);
  await under('AI lines');
  await expect(page.getByText('None in this innings yet')).toBeVisible();
  await under('By over');
  await expectOver(page, 18);
});

test('the scorecard and the chart switch innings together', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(FINISHED);
  await expect(page.getByRole('table', { name: 'Konark Comets batting' })).toBeVisible();
  await page.getByRole('group', { name: 'Innings' }).getByRole('button', { name: /THF 148\/9/ }).click();
  await expect(page.getByRole('table', { name: 'Thar Falcons batting' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fall of wickets' }).locator('+ ol').getByRole('listitem')).toHaveCount(9);
  await expect(chart(page).getByRole('button')).toHaveCount(20);
  await expectOver(page, 20);
  await expect(page.getByRole('heading', { name: 'THF innings summary' })).toBeVisible();
});

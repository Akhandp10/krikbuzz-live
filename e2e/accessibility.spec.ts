import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test, waitForOpenOver } from './helpers.js';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'];
const openTab = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name }).click();

async function audit(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const found = violations.map((v) => `${where}: ${v.id} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')})`);
  expect(found).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  test(`the same on one wide screen, ${theme}, with a match that is being played`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((t) => localStorage.setItem('krikbuzz.theme', t), theme);
    await page.goto('/');
    await expect(page.locator('[data-seq]').first()).toBeVisible({ timeout: 20_000 });
    for (const tab of TABS.slice(1)) {
      await openTab(page, tab);
      await page.waitForTimeout(300);
      await audit(page, tab);
    }
  });

  test(`no WCAG A or AA problems that axe can find, ${theme}, every tab and the login dialog`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((t) => localStorage.setItem('krikbuzz.theme', t), theme);
    await page.goto('/match/falcons-comets');
    await expect(page.getByTestId('live-status')).toHaveText('Finished');
    for (const tab of TABS) {
      await openTab(page, tab);
      await page.waitForTimeout(300);
      await audit(page, tab);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${tab} overflows`).toBeLessThanOrEqual(0);
    }
    await page.getByRole('button', { name: 'Log in' }).click();
    await audit(page, 'login');
  });
}

test('every control is at least 44 px high', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('live-status')).toHaveText('Live');
  for (const tab of TABS) {
    await openTab(page, tab);
    await page.waitForTimeout(300);
    const small = await page.locator('button:visible, input:visible, nav a:visible').evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.textContent || el.getAttribute('aria-label')),
    );
    expect(small, tab).toEqual([]);
  }
});

test('keyboard only: reach a tab, predict, and return to the button after Escape', async ({ page, browserName }) => {
  test.setTimeout(80_000);
  // Safari's Tab skips buttons unless the user changes a setting. Option+Tab always reaches them.
  const tabKey = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.goto('/');
  await expect(page.getByTestId('live-status')).toHaveText('Live');
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '');
  const tabUntil = async (matches: RegExp) => {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(tabKey);
      if (matches.test(await focused())) return;
    }
    throw new Error(`Tab never reached ${matches}`);
  };
  await tabUntil(/^Predict$/);
  await page.keyboard.press('Enter');
  await waitForOpenOver(page);
  await tabUntil(/^0–5 runs in over/);
  // The focus ring must be visible, not only present.
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe('solid');
  await page.keyboard.press('Space');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await focused()).toMatch(/runs in over/);
});

test('dark is the default whatever the system prefers; the switch works and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await background();
  expect(dark).toBe('rgb(10, 14, 23)');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  expect(await background()).toBe('rgb(242, 245, 250)');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible();
  expect(await background()).toBe('rgb(242, 245, 250)');
});

test('on a short landscape screen the scoreboard scrolls away and leaves room for the feed', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/match/falcons-comets');
  await expect(page.locator('[data-seq]').first()).toBeVisible();
  await page.mouse.wheel(0, 900);
  await expect(page.getByRole('region', { name: 'Scoreboard' })).not.toBeInViewport();
});

test('the chart has every over of both innings, although the feed starts with only the last ten', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const bars = page.getByTestId('over-chart').getByRole('button');
  const total = async () => (await bars.evaluateAll((els) => els.map((el) => Number(/: (\d+) run/.exec(el.textContent)![1])))).reduce((a, b) => a + b, 0);
  await expect(bars).toHaveCount(18);
  expect(await total()).toBe(152);
  await openTab(page, 'Scorecard');
  await page.getByRole('group', { name: 'Innings' }).getByRole('button', { name: /THF/ }).click();
  await openTab(page, 'Live');
  await expect(bars).toHaveCount(20);
  expect(await total()).toBe(148);
});

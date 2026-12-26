import { expect, test } from './helpers.js';

test('recent balls are spelled out on hover, tap and keyboard focus', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const balls = page.getByRole('list', { name: /Last ten balls/ }).getByRole('button');
  const detail = page.getByTestId('ball-detail');
  await expect(balls).toHaveCount(10);
  await expect(detail).toContainText('Six · 17.3, Pranav Ahluwalia to Imaad Qazi'); // The newest by default.

  const spelledOut = async (i: number) => {
    const [, ball, players] = /^\w+\. (\S+), (.+?): /.exec((await balls.nth(i).getAttribute('aria-label'))!)!;
    await expect(detail).toContainText(`${ball}, ${players}`);
  };
  await balls.nth(7).hover();
  await spelledOut(7);
  await expect(detail).toContainText('Four');
  await page.mouse.move(0, 0);
  await balls.nth(3).click();
  await spelledOut(3);
  await balls.nth(0).focus();
  await spelledOut(0);
  await balls.nth(0).blur();
  await expect(detail).toContainText('17.3');
});

test('the win chance is called an estimate, never AI, adds up to 100, and ends with the match', async ({ page }) => {
  await page.goto('/');
  const bar = page.getByTestId('win-chance');
  await expect(bar).toContainText('Estimate', { timeout: 25_000 });
  const [a, b] = [...(await bar.innerText()).matchAll(/(\d+)%/g)].map((m) => Number(m[1]));
  expect(a! + b!).toBe(100);
  await expect(bar).not.toContainText('AI');
  await page.goto('/match/falcons-comets');
  await expect(page.getByTestId('live-status')).toHaveText('Finished');
  await expect(bar).toHaveCount(0);
});

test('a small scoreboard appears once the large one has scrolled away', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const mini = page.getByTestId('mini-score');
  await expect(page.locator('[data-seq]').first()).toBeVisible();
  await expect(mini).not.toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await expect(mini).toBeInViewport();
  await expect(mini).toContainText('152/2');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(mini).not.toBeInViewport();
});

test('with reduced motion nothing animates', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('runs')).toBeVisible();
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll('*')].filter((el) => {
      const s = getComputedStyle(el);
      return s.animationName !== 'none' || s.transitionDuration.split(',').some((d) => parseFloat(d) > 0);
    }).length,
  );
  expect(moving).toBe(0);
});

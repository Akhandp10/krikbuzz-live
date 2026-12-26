import { expect, test } from './helpers.js';

test('the balls of this over are spelled out on hover, tap and keyboard focus', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  const balls = page.getByRole('list', { name: /Balls of this over/ }).getByRole('button');
  const detail = page.getByTestId('ball-detail');
  await expect(page.getByTestId('live-status')).toHaveText('Finished'); // All balls have arrived.
  const last = (await balls.count()) - 1;
  await expect(detail).toHaveText('');

  const spelledOut = async (i: number) => {
    const [, ball, players] = /^\w+\. (\S+), (.+?): /.exec((await balls.nth(i).getAttribute('aria-label'))!)!;
    await expect(detail).toContainText(`${ball}, ${players}`);
  };
  await balls.nth(last).hover();
  await expect(detail).toHaveText('Six · 17.3, Pranav Ahluwalia to Imaad Qazi');
  await page.mouse.move(0, 0);
  await expect(detail).toHaveText('');
  await balls.nth(1).click();
  await spelledOut(1);
  await balls.nth(0).focus();
  await spelledOut(0);
  await balls.nth(0).blur();
  await expect(detail).toHaveText('');
});

test('this over has a place for every ball still to come, also after wides and no-balls', async ({ page }) => {
  await page.goto('/');
  const list = page.getByTestId('this-over');
  await expect(list.locator('li').first()).toBeAttached({ timeout: 20_000 });
  for (let i = 0; i < 40; i++) {
    const { extra, legal, empty, height } = await list.evaluate((el) => {
      const labels = [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')!);
      const extra = labels.filter((l) => /: (.*, )?(wide|no-ball)/i.test(l)).length;
      return { extra, legal: labels.length - extra, empty: el.querySelectorAll('li[aria-hidden]').length, height: el.clientHeight };
    });
    // A finished innings has no more balls to come.
    if (empty > 0) expect(legal + empty, `${extra} extra`).toBe(6);
    expect(height).toBe(44);
    await page.waitForTimeout(250);
  }
});

test('the win chance is called an estimate, never AI, adds up to 100, and ends with the match', async ({ page }) => {
  await page.goto('/');
  const bar = page.getByTestId('win-chance');
  await expect(bar).toContainText('(estimate)', { timeout: 25_000 });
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

for (const [width, height] of [[360, 740], [768, 1024], [1280, 720]] as const) {
  test(`at ${width}x${height} the tabs stay where they are when the score arrives`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    // The score and the list of matches.
    await page.route(/\/api\/matches(\/demo)?$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/');
    await expect(page.getByTestId('live-status')).toHaveText('Connecting');
    const tabs = page.getByRole('group', { name: 'Show' });
    const before = (await tabs.boundingBox())!.y;
    release();
    await expect(page.getByTestId('runs')).toBeVisible();
    await expect(page.getByRole('link', { name: /KCO v MME/ })).toBeVisible();
    // In a chase the red block can need one more line.
    expect(Math.abs((await tabs.boundingBox())!.y - before)).toBeLessThan(25);
  });
}

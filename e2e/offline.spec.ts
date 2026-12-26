import type { Page } from '@playwright/test';
import { expect, test } from './helpers.js';

test.use({ serviceWorkers: 'allow' });

/** The first visit installs the app. From then on it opens without a network. */
async function installed(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('live-status')).toHaveText('Live');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    }
  });
}

test('opens offline with the last scorecard and its time, never as live, and recovers', async ({ page, context }) => {
  await installed(page);
  const runs = Number(await page.getByTestId('runs').textContent());
  await context.setOffline(true);
  await page.reload();

  const saved = page.getByTestId('offline');
  await expect(saved.getByRole('heading', { name: 'Saved scorecard' })).toBeVisible();
  await expect(saved.getByRole('status')).toContainText(/You are offline\. Last updated \d{1,2}[:.]\d{2}/);
  await expect(saved.getByRole('table', { name: /batting/ }).first()).toBeVisible();
  // Nothing on the page may look live.
  await expect(page.getByTestId('live-status')).toHaveCount(0);
  await expect(page.getByTestId('feed')).toHaveCount(0);
  await expect(page.getByText('Live now')).toHaveCount(0);

  await context.setOffline(false);
  await expect(page.getByTestId('live-status')).toHaveText('Live', { timeout: 25_000 });
  await expect(saved).toHaveCount(0);
  expect(Number(await page.getByTestId('runs').textContent())).toBeGreaterThanOrEqual(runs);
});

test('no answer of the API is ever stored by the service worker', async ({ page }) => {
  await installed(page);
  await page.getByRole('button', { name: 'Scorecard' }).click();
  await expect(page.getByRole('table').first()).toBeVisible();
  const urls = await page.evaluate(async () => {
    const all: string[] = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) all.push(new URL(r.url).pathname);
    return all;
  });
  expect(urls).toContain('/');
  expect(urls.some((u) => u.startsWith('/assets/') && u.endsWith('.js'))).toBe(true);
  expect(urls.filter((u) => u.startsWith('/api'))).toEqual([]);
});

test('a match never opened before says honestly that it cannot load', async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);
  await page.goto('/match/falcons-comets');
  await expect(page.getByText('The match did not load')).toBeVisible();
});

test('has everything a browser needs to offer installing', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const res = await request.get(href!);
  expect(res.headers()['content-type']).toContain('manifest+json');
  const manifest = (await res.json()) as { name: string; start_url: string; display: string; icons: { src: string; sizes: string }[] };
  expect(manifest).toMatchObject({ name: 'Krikbuzz Live', start_url: '/', display: 'standalone' });
  expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of manifest.icons) {
    const image = await request.get(icon.src);
    expect(image.headers()['content-type']).toBe('image/png');
    const png = await image.body();
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
  }
});

import { expect, test as base, type Page } from '@playwright/test';

/** Like Playwright's test, but any uncaught error in the page fails it. */
export const test = base.extend<{ noPageErrors: void }>({
  noPageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // React reports errors it catches in the error boundary to the console only.
      page.on('console', (m) => m.type() === 'error' && /TypeError|ReferenceError|Minified React/.test(m.text()) && errors.push(m.text()));
      await use();
      expect(errors).toEqual([]);
      await expect(page.getByText('This page stopped working')).toHaveCount(0);
    },
    { auto: true },
  ],
});
export { expect };

/** In the last over of a match nothing is left to predict. That passes within half a minute. */
export async function waitForOpenOver(page: Page) {
  await expect(page.getByRole('button', { name: /^0–5 runs in over/ }).first()).toBeVisible({ timeout: 40_000 });
}

/** Fills the login dialog that is open. */
export async function signUp(page: Page, name: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Email').fill(`e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
  await dialog.getByLabel('Password').fill('a-good-password');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog).toBeHidden();
}

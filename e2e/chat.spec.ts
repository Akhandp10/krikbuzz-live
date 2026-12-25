import { expect, test } from '@playwright/test';
import { signUp } from './helpers.js';

test('a message survives the login, reaches another fan live, and markup stays text', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Chat' }).click();
  await expect(other.getByTestId('live-status')).toHaveText('Live');

  await page.goto('/');
  await page.getByRole('button', { name: 'Chat' }).click();
  const input = page.getByLabel('Your message');
  const text = `<b>What a shot</b> ${Date.now()}`;
  await input.fill(text);
  await input.press('Enter');
  await signUp(page, 'Bela');

  await expect(page.getByTestId('chat').getByText(text)).toBeVisible();
  await expect(other.getByTestId('chat').getByText(text)).toBeVisible();
  await expect(input).toHaveValue('');
  await other.context().close();
});

test('blocked and too fast messages explain why and keep the draft', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Chat' }).click();
  const input = page.getByLabel('Your message');
  await input.fill('chutiya umpire');
  await input.press('Enter');
  await signUp(page, 'Chirag');
  await expect(page.getByRole('alert')).toContainText('breaks the chat rules');
  await expect(input).toHaveValue('chutiya umpire');

  for (let i = 1; i <= 4; i++) {
    await input.fill(`good ball ${i}`);
    await input.press('Enter');
    await expect(input).toHaveValue('');
  }
  await input.fill('one too many');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('too fast');
  await expect(input).toHaveValue('one too many');
});

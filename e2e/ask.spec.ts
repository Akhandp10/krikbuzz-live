import { expect, test } from './helpers.js';

test('questions are answered from the match without a login, and others are declined', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  await page.getByRole('button', { name: 'Ask', exact: true }).first().click();
  const answers = page.getByTestId('answers').getByRole('listitem');

  await page.getByRole('button', { name: 'Who is the top scorer?' }).click();
  await expect(answers.first()).toContainText(/Top scorer of the match: Imaad Qazi of Konark Comets, 81 runs from 35 balls/);
  await answers.first().getByText('Where this comes from').click();
  await expect(answers.first()).toContainText('Konark Comets');

  const input = page.getByLabel('Your question');
  await input.fill('Will it rain tomorrow?');
  await input.press('Enter');
  await expect(answers.first()).toContainText('only answer from the data of this match');
});

test('a finished innings shows its summary, and every ball has commentary', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  await expect(page.getByRole('heading', { name: 'KCO innings summary' })).toBeVisible();
  await expect(page.locator('[data-seq]').first()).toContainText('Qazi');
});

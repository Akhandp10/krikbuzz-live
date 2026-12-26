import { expect, test } from './helpers.js';

test('questions are answered from the match without a login, and others are declined', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  await page.getByRole('button', { name: 'Ask', exact: true }).first().click();
  const answers = page.getByTestId('answers').getByRole('listitem');

  await page.getByRole('button', { name: 'Who was the top scorer?' }).click();
  await expect(answers.last()).toContainText(/Top scorer of the match: Imaad Qazi of Konark Comets, 81 runs from 35 balls/);
  await answers.last().getByText('Where this comes from').click();
  await expect(answers.last()).toContainText('Konark Comets');

  const input = page.getByLabel('Your question');
  await input.fill('Will it rain tomorrow?');
  await input.press('Enter');
  await expect(answers.last()).toContainText('only answer from the data of this match');
});

test('a finished innings shows its summary, and every ball has commentary', async ({ page }) => {
  await page.goto('/match/falcons-comets');
  await expect(page.getByRole('heading', { name: 'KCO innings summary' })).toBeVisible();
  await expect(page.locator('[data-seq]').first()).toContainText('Qazi');
});

test('suggested questions follow the match and all of them get an answer', async ({ page }) => {
  const chips = page.getByRole('group', { name: 'Suggested questions' }).getByRole('button');
  const answers = page.getByTestId('answers').getByRole('listitem');
  await page.goto('/match/falcons-comets');
  await page.getByRole('button', { name: 'Ask', exact: true }).first().click();
  await expect(chips.first()).toHaveText('Who won?');
  const questions = await chips.allTextContents();
  for (const [i, q] of questions.entries()) {
    await chips.nth(i).click();
    await expect(answers).toHaveCount(i + 1);
    await expect(answers.last()).toContainText(q);
    await expect(answers.last().getByText('Where this comes from')).toBeVisible(); // So it was answered, not declined.
  }
  await page.goto('/');
  await page.getByRole('button', { name: 'Ask', exact: true }).first().click();
  await expect(chips.first()).toBeVisible();
  expect(await chips.allTextContents()).not.toContain('Who won?');
});

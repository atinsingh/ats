import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { api, signIn } from '../support/auth';

test('the weekly update is drafted, edited and set to repeat, and shows no rates (IATS-268)', async ({ page }) => {
  await signIn(page, 'riley.recruiter');
  const subs = JSON.parse((await api(page, 'GET', '/api/svc/application/api/v1/submittals')).body) as {
    clientId?: string;
    status: string;
    billRate?: number;
  }[];
  const sent = subs.find((s) => s.clientId && s.billRate && s.status !== 'AWAITING_APPROVAL' && s.status !== 'WITHDRAWN');
  await page.goto('/recruiter/ai-recruiter');
  await page.locator(`section[aria-labelledby="weekly"] a[href*="${sent!.clientId}"]`).click();
  await page.waitForURL(/clients\/.+#weekly/);

  const panel = page.locator('#weekly');
  const text = panel.getByRole('textbox');
  const draft = await text.inputValue();
  expect(draft).toContain('Here is where things stand this week.');
  expect(draft).not.toMatch(/\$|\/hr|margin/i);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([]);
  if (process.env.SHOTS) await panel.screenshot({ path: `${process.env.SHOTS}/weekly.png` });

  await text.fill(`${draft}\n\nThanks, Riley`);
  const mail = decodeURIComponent((await panel.getByRole('link', { name: 'Write the email' }).getAttribute('href'))!);
  expect(mail).toContain('Thanks, Riley');

  await panel.getByRole('button', { name: 'Remind me next week' }).click();
  await expect(panel.getByRole('status')).toContainText('Next reminder:');
  // Saving the reminder must not lose what was typed.
  await expect(text).toHaveValue(/Thanks, Riley$/);
  await page.getByRole('button', { name: /^Done ?: Send the weekly update$/ }).first().click();
  await expect(panel.getByRole('button', { name: 'Remind me next week' })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

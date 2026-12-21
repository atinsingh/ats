import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, signIn } from '../support/auth';

const problems = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes[0]?.target}`,
  );
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
/** A button's hidden label may be read with a space before the colon. */
const named = (action: string, step: string) => new RegExp(`^${action} ?: ${step}$`);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

test('a promise gets a date, shows on the day, and moves to a colleague (IATS-267)', async ({ page, browser }) => {
  await signIn(page, 'riley.recruiter');
  const tag = `${Date.now()}`;
  const call = `Call about the start date ${tag}`;
  const send = `Send the job description ${tag}`;
  const [person] = JSON.parse((await api(page, 'GET', '/api/svc/candidate/api/v1/candidates?limit=1')).body) as { id: string }[];

  await page.goto(`/recruiter/candidates/${person!.id}`);
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Next step', exact: true }) });
  await panel.getByRole('button', { name: 'Save next step' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Write what happens next.');
  await panel.getByLabel('What happens next?').fill(call);
  await panel.getByRole('button', { name: 'Save next step' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Choose a date.');
  await panel.getByRole('group', { name: 'By when' }).getByLabel('By when: another day').fill(today());
  await panel.getByRole('button', { name: 'Save next step' }).click();
  await expect(panel.getByText(call, { exact: true })).toBeVisible();
  // One tap for a usual date.
  await panel.getByLabel('What happens next?').fill(send);
  await panel.getByRole('group', { name: 'By when' }).getByRole('button', { name: 'Next week' }).click();
  await panel.getByRole('button', { name: 'Save next step' }).click();
  await expect(panel.getByText(send, { exact: true })).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await shot(page, 'candidate');

  await page.goto('/recruiter/today');
  const mine = page.locator('section[aria-labelledby="steps-title"]');
  await expect(mine.getByText(call, { exact: true })).toBeVisible();
  await expect(mine.getByText(send, { exact: true })).toHaveCount(0);
  await expect(mine.getByText(/more after today/)).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await shot(page, 'today');

  await mine.getByRole('button', { name: named('Done', call) }).click();
  await expect(mine.getByRole('status')).toContainText(`Done: ${call}`);
  await mine.getByRole('button', { name: 'Undo' }).click();
  await expect(mine.getByRole('button', { name: named('Done', call) })).toBeVisible();
  await mine.getByRole('button', { name: named('Move the date', call) }).click();
  await mine.getByRole('group', { name: 'Move to' }).getByRole('button', { name: 'Next week' }).click();
  await mine.getByRole('button', { name: 'Save date' }).click();
  await expect(mine.getByText(call, { exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Riley is away: the firm admin moves everything Riley holds to Sam.
  const admin = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await signIn(admin, 'avery.admin');
  await admin.goto('/recruiter/agency');
  await admin.getByRole('button', { name: 'Hand over next steps' }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('From').click();
  await admin.getByRole('option', { name: /Riley Recruiter/ }).click();
  await dialog.getByLabel('To', { exact: true }).click();
  await admin.getByRole('option', { name: 'Sam Recruiter' }).click();
  expect(await problems(admin)).toEqual([]);
  await shot(admin, 'handover');
  await dialog.getByRole('button', { name: /^Move \d+ steps/ }).click();
  await expect(dialog.getByRole('status')).toContainText('moved to Sam Recruiter');

  await page.goto(`/recruiter/candidates/${person!.id}`);
  await expect(panel.getByRole('listitem').filter({ hasText: call })).toContainText('Sam Recruiter');
  for (const step of [call, send]) {
    await panel.getByRole('button', { name: named('Done', step) }).click();
    await expect(panel.getByRole('button', { name: named('Done', step) })).toHaveCount(0);
  }
});

test('a client carries next steps too', async ({ page }) => {
  await signIn(page, 'riley.recruiter');
  const [client] = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/clients')).body) as { id: string }[];
  const step = `Weekly update ${Date.now()}`;
  await page.goto(`/recruiter/clients/${client!.id}`);
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Next step', exact: true }) });
  await panel.getByLabel('What happens next?').fill(step);
  await panel.getByRole('group', { name: 'By when' }).getByRole('button', { name: 'Next week' }).click();
  await panel.getByRole('button', { name: 'Save next step' }).click();
  await expect(panel.getByText(step, { exact: true })).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await panel.getByRole('button', { name: named('Done', step) }).click();
  await expect(panel.getByRole('button', { name: named('Done', step) })).toHaveCount(0);
});

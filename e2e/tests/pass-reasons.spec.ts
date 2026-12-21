import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, signIn } from '../support/auth';
import { PORTAL_URL } from '../support/env';

async function call<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  const r = await api(page, method, `/api/svc/${path}`, body);
  if (r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${r.body.slice(0, 300)}`);
  return (r.body ? JSON.parse(r.body) : null) as T;
}

const problems = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes[0]?.target}`,
  );

test('a client says why they passed, and three silent passes ask for a call (IATS-262)', async ({ page, browser }) => {
  await signIn(page, 'riley.recruiter');
  const title = `Pass reasons check ${Date.now()}`;
  const client = await call<{ id: string }>(page, 'POST', 'job/api/v1/clients', { name: `${title} client`, status: 'ACTIVE' });
  const job = await call<{ id: string }>(page, 'POST', 'job/api/v1/jobs', {
    title,
    description: 'Made-up order for a browser test.',
    organizationId: client.id,
    skills: ['Java'],
    employmentType: 'CONTRACT',
    currencyCode: 'CAD',
  });
  await call(page, 'POST', `job/api/v1/jobs/${job.id}/publish`);
  const applications: string[] = [];
  try {
    const people = (await call<{ id: string }[]>(page, 'GET', 'candidate/api/v1/candidates?limit=4')).slice(0, 4);
    const items: { submittalId: string; displayName: string }[] = [];
    for (const [i, p] of people.entries()) {
      const app = await call<{ id: string }>(page, 'POST', 'application/api/v1/applications', {
        jobId: job.id,
        candidateProfileId: p.id,
        source: 'IMPORT',
      });
      applications.push(app.id);
      const sub = await call<{ id: string }>(page, 'POST', 'application/api/v1/submittals', {
        applicationId: app.id,
        clientId: client.id,
      });
      await call(page, 'POST', `application/api/v1/submittals/${sub.id}/approve`);
      items.push({ submittalId: sub.id, displayName: `Person ${i + 1}` });
    }
    const link = await call<{ token: string }>(page, 'POST', 'application/api/v1/submittals/shortlists', {
      jobId: job.id,
      clientId: client.id,
      contactName: 'Dana',
      items,
    });

    // The client, on a phone.
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await phone.goto(`${PORTAL_URL}/shortlist/${link.token}`);
    const person = (n: number) => phone.locator('li').filter({ hasText: `Person ${n}` });
    const pass = async (n: number) => {
      await person(n).getByRole('button', { name: 'Pass', exact: true }).click();
      await expect(person(n).getByText('Your pass is saved.')).toBeVisible();
    };
    await pass(1);
    expect(await problems(phone)).toEqual([]);
    expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/phone-why.png`, fullPage: true });
    await person(1).getByRole('button', { name: 'Skip' }).click();
    await pass(2);
    await person(2).getByRole('button', { name: 'Not the right fit' }).click();
    await person(2).getByRole('button', { name: 'Save reason' }).click();
    await expect(person(2).getByText('Your pass is saved.')).toHaveCount(0);

    const section = page.locator('section[aria-labelledby="unclear"]');
    const flagged = section.getByText(title);
    await page.goto('/recruiter/ai-recruiter');
    await expect(page.getByRole('heading', { name: 'People to call' })).toBeVisible();
    await expect(flagged).toHaveCount(0);
    // Leaving the page without answering why still keeps the pass.
    await pass(3);
    await phone.reload();
    await expect(person(3).getByText('You passed')).toBeVisible();

    await page.reload();
    const card = section.locator('div').filter({ hasText: title }).filter({ has: page.getByRole('link', { name: /^Ask for a call/ }) }).last();
    await expect(card).toContainText('passed on the last 3 people');
    const mail = decodeURIComponent((await card.getByRole('link', { name: /^Ask for a call/ }).getAttribute('href'))!);
    expect(mail).toContain('15 minutes');
    expect(await problems(page)).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/unclear.png` });

    // After the call, the recruiter fills one in and the warning goes.
    await card.getByRole('button', { name: /^Add why/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Save reason' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Choose why they passed');
    await dialog.getByLabel('Fit', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Save reason' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Write what did not fit');
    expect(await problems(page)).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/add-why.png` });
    await dialog.getByLabel('What did not fit?').fill('Wants someone who has led a team');
    await dialog.getByRole('button', { name: 'Save reason' }).click();
    await expect(flagged).toHaveCount(0);

    // The fourth answer comes by phone: a pass needs a reason there too.
    await page.goto('/recruiter/submittals');
    const row = page.getByRole('row').filter({ hasText: title });
    await row.getByRole('button', { name: /^Record reply/ }).click();
    await dialog.getByLabel(/^Passed/).check();
    await dialog.getByRole('button', { name: 'Save reply' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Choose why they passed');
    await dialog.getByLabel('Pay or rate').check();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/record.png` });
    await dialog.getByRole('button', { name: 'Save reply' }).click();
    await expect(row.getByText('Why: Pay or rate')).toBeVisible();
  } finally {
    // Closed out, so these passes do not wait on the Today page.
    for (const id of applications) {
      await api(page, 'POST', `/api/svc/application/api/v1/applications/${id}/status`, { to: 'REJECTED' });
    }
    await api(page, 'POST', `/api/svc/job/api/v1/jobs/${job.id}/close`);
  }
});

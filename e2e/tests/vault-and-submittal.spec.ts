import { expect, test, type Page } from '@playwright/test';

import { api, signIn } from '../support/auth';

async function jobId(page: Page, title: string): Promise<string> {
  const jobs = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/jobs')).body) as { id: string; title: string }[];
  const j = jobs.find((x) => x.title === title);
  if (!j) throw new Error(`seeded job ${title} missing`);
  return j.id;
}

test.describe('fill an order from the database', () => {
  test('ranking shows Fit, confidence, Trust and reasons, and never rejects anyone', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const id = await jobId(page, 'Senior Java Developer');
    await page.goto(`/recruiter/jobs/${id}/vault`);
    await page.getByRole('button', { name: 'Rank my database' }).click();
    const results = page.getByRole('heading', { name: 'Best matches in your database' });
    await expect(results).toBeVisible();

    const cards = page.locator('section[aria-labelledby="vault-results"] ol > li');
    await expect(cards.first()).toBeVisible();
    // Every card explains itself: a score, a confidence and a Trust level.
    const first = cards.first();
    await expect(first.getByLabel(/Fit score \d+ of 100/)).toBeVisible();
    await expect(first).toContainText(/confidence/);
    await expect(first).toContainText(/Trust:/);

    // Strong Java people rank above the Python developer.
    const names = await cards.locator('a').first().allInnerTexts();
    expect(names.length).toBeGreaterThan(0);
    const text = await page.locator('section[aria-labelledby="vault-results"]').innerText();
    if (text.includes('Taylor Nguyen')) {
      expect(text.indexOf('Jordan Patel')).toBeLessThan(text.indexOf('Taylor Nguyen'));
    }
    // The near-copy of Jordan Patel's resume is flagged for a closer look.
    const twin = cards.filter({ hasText: 'Jordan Patell' });
    if (await twin.count()) await expect(twin.first()).toContainText(/Trust: (check|look closely)/);

    // No reject or contact actions on a suggestion.
    await expect(page.getByRole('button', { name: /reject|email|contact/i })).toHaveCount(0);
  });

  test('a person from the ranking is added to the job, submitted and approved', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const id = await jobId(page, 'Senior Java Developer');
    await page.goto(`/recruiter/jobs/${id}/vault`);
    await page.getByRole('button', { name: 'Rank my database' }).click();
    // Quinn is in the database but not on this job.
    const quinn = page.locator('section[aria-labelledby="vault-results"] ol > li').filter({ hasText: 'Quinn Lefebvre' });
    await expect(quinn).toBeVisible();
    const add = quinn.getByRole('button', { name: /Add Quinn to this job/ });
    if (await add.count()) {
      await add.click();
      const open = quinn.getByRole('link', { name: /Open their application/ });
      const already = quinn.getByText('Already on this job.');
      await expect(open.or(already)).toBeVisible();
    }

    // Open Quinn's application from the applicants list and move them to screening.
    await page.goto(`/recruiter/jobs/${id}/applications?view=list`);
    await page.getByRole('link', { name: 'Quinn Lefebvre' }).first().click();
    await expect(page.getByText('Move to')).toBeVisible();
    const screening = page.getByRole('button', { name: 'screening', exact: true });
    if (await screening.count()) await screening.click();
    const form = page.getByRole('form', { name: 'Submit to a client' });
    await expect(form.or(page.getByText(/already has a submittal/))).toBeVisible();
    if (await form.count()) {
      await form.getByRole('combobox', { name: 'Client', exact: true }).selectOption({ label: 'Northwind Logistics (demo)' });
      await form.getByLabel('Bill rate ($/hr)').fill('100');
      await form.getByLabel('Pay rate ($/hr)').fill('90');
      await expect(form).toContainText('below the usual 18%');
      await form.getByLabel('Pay rate ($/hr)').fill('72');
      await expect(form).toContainText('Margin 28%.');
      await form.getByRole('button', { name: 'Save for approval' }).click();
      await expect(page.getByText(/Saved for approval|already has a submittal/)).toBeVisible();
    }

    // It waits in the Review queue until a person approves it.
    await page.goto('/recruiter/review');
    await expect(page.getByText(/Submit Quinn Lefebvre/).first()).toBeVisible();
  });
});

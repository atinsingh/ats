import { expect, test, type Page } from '@playwright/test';

import { api, signIn } from '../support/auth';

type App = { id: string; candidateProfileId: string; status: string };

async function seededApp(page: Page, status: string): Promise<App> {
  const jobs = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/jobs')).body) as { id: string; title: string }[];
  const job = jobs.find((j) => j.title === 'Senior Java Developer')!;
  const apps = JSON.parse((await api(page, 'GET', `/api/svc/application/api/v1/jobs/${job.id}/applications`)).body) as App[];
  const app = apps.find((a) => a.status === status);
  if (!app) throw new Error(`no ${status} application on the seeded job`);
  return app;
}

test.describe('review, interviews and background checks', () => {
  test('approving the waiting submittal records who approved it', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    await page.goto('/recruiter/review');
    const item = page.getByText('Submit Jordan Patel to Northwind Logistics (demo)').first();
    test.skip((await item.count()) === 0, 'the seeded submittal was already decided on this environment');
    await item.click();
    await page.getByRole('button', { name: 'Approve submittal' }).click();
    // Leaving straight away, inside the undo window, must still save the decision.
    await page.goto('/recruiter/submittals');
    await expect(async () => {
      const rows = JSON.parse((await api(page, 'GET', '/api/svc/application/api/v1/submittals')).body) as {
        status: string;
        approvedByUserId?: string | null;
      }[];
      const decided = rows.filter((r) => r.approvedByUserId);
      expect(decided.length).toBeGreaterThan(0);
    }).toPass({ timeout: 20_000 });
  });

  test("tomorrow's seeded interview is on the Interviews page", async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    await page.goto('/recruiter/interviews');
    const week = page.getByRole('region', { name: 'This week' });
    // Each real interview names the candidate, not only the interview type.
    await expect(week.getByRole('link', { name: /Morgan Chen/ })).toBeVisible();
  });

  test('a firm admin orders a background check from the test partner for an offered candidate', async ({ page }) => {
    await signIn(page, 'avery.admin');
    const app = await seededApp(page, 'OFFERED');
    await page.goto(`/recruiter/checks?application=${app.id}&candidate=${app.candidateProfileId}`);
    const order = page.locator('section[aria-labelledby="checks-order"]');
    const inProgress = page.getByText(/already has a check in progress for this offer/);
    await expect(order.or(inProgress)).toBeVisible();
    if (await order.count()) {
      await expect(order.getByRole('heading', { name: /Order a check for Casey Okafor/ })).toBeVisible();
      const boxes = order.locator('fieldset input[type="checkbox"]');
      if (!(await boxes.first().isChecked())) await boxes.first().check();
      await order.getByRole('checkbox', { name: /I told the candidate/ }).check();
      await order.getByRole('button', { name: 'Order check' }).click();
      await expect(page.getByText(/Test partner will email Casey Okafor/)).toBeVisible();
      // Once a check is open, the page no longer offers a second order for the same offer.
      await expect(order).toHaveCount(0);
    }
    const withPartner = page.getByRole('region', { name: /With the partner/ });
    await expect(withPartner.locator(`a[href*="app=${app.id}"]`)).toBeVisible();
  });

  test('the Reports funnel never shows more than 100% of the step before', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    await page.goto('/recruiter/reports');
    const funnel = page.getByRole('table').first();
    await expect(funnel).toBeVisible();
    const shares = (await funnel.innerText()).match(/\d+%/g) ?? [];
    expect(shares.map((x) => Number.parseInt(x, 10)).filter((n) => n > 100)).toEqual([]);
  });
});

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
  (
    await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  ).violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`);

test('a client reads a client-ready pack by initials, offers times, and the recruiter follows through (IATS-271)', async ({
  page,
  browser,
}) => {
  await signIn(page, 'riley.recruiter');
  const title = `Client pack check ${Date.now()}`;
  const client = await call<{ id: string }>(page, 'POST', 'job/api/v1/clients', {
    name: `${title} client`,
    status: 'ACTIVE',
    candidateNameDisplay: 'INITIALS',
  });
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
    const [person] = await call<{ id: string; fullName: string }[]>(
      page,
      'GET',
      'candidate/api/v1/candidates?limit=1',
    );
    const app = await call<{ id: string }>(page, 'POST', 'application/api/v1/applications', {
      jobId: job.id,
      candidateProfileId: person!.id,
      source: 'IMPORT',
    });
    applications.push(app.id);
    const sub = await call<{ id: string }>(page, 'POST', 'application/api/v1/submittals', {
      applicationId: app.id,
      clientId: client.id,
    });
    await call(page, 'POST', `application/api/v1/submittals/${sub.id}/approve`);
    // The request asks for full names; the client's own setting in job-service still wins.
    const link = await call<{ token: string }>(
      page,
      'POST',
      'application/api/v1/submittals/shortlists',
      {
        jobId: job.id,
        clientId: client.id,
        contactName: 'Dana',
        // Ignored: the firm's own name is read for the tenant.
        firmName: 'Someone Else Staffing',
        nameDisplay: 'FULL',
        items: [
          {
            submittalId: sub.id,
            displayName: person!.fullName,
            summary: `${person!.fullName} has eight years of Java.`,
          },
        ],
      },
    );

    // The client, on a small phone.
    const phone = await (
      await browser.newContext({ viewport: { width: 360, height: 780 } })
    ).newPage();
    await phone.goto(`${PORTAL_URL}/shortlist/${link.token}`);
    await expect(phone.getByText(/^From /)).toBeVisible();
    await expect(phone.getByText('From Someone Else Staffing')).toHaveCount(0);
    await expect(phone.getByText(/^Please reply by end of \w+ \d+ \w+ \(.+\)\.$/)).toBeVisible();
    for (const part of person!.fullName
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 1)) {
      await expect(phone.locator('main')).not.toContainText(part);
    }
    const card = phone.locator('li').first();
    await card
      .getByLabel('Times that suit you for an interview (optional)')
      .fill('Tue or Wed after 2pm');
    expect(await problems(phone)).toEqual([]);
    expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (process.env.SHOTS)
      await phone.screenshot({ path: `${process.env.SHOTS}/client-pack.png`, fullPage: true });
    await card.getByRole('button', { name: 'Interview', exact: true }).click();
    await expect(card.getByText('You asked to interview')).toBeVisible();

    // The recruiter sees the times and a step to book the interview. Nothing went to the candidate.
    await page.goto('/recruiter/submittals');
    const row = page.getByRole('row').filter({ hasText: title });
    await expect(row.getByText('Times they offered: Tue or Wed after 2pm')).toBeVisible();
    const steps = await call<{ body: string }[]>(
      page,
      'GET',
      `application/api/v1/next-steps?subjectType=CANDIDATE&subjectId=${person!.id}`,
    );
    expect(steps.some((s) => s.body.startsWith('Book the interview'))).toBe(true);
    expect(await problems(page)).toEqual([]);

    // How quickly this client answers, and its name setting, on the client page.
    await page.goto(`/recruiter/clients/${client.id}`);
    await expect(page.getByText(/^Usually answers /)).toBeVisible();
    await expect(page.getByLabel('Initials only')).toBeChecked();
    expect(await problems(page)).toEqual([]);
  } finally {
    for (const id of applications) {
      await api(page, 'POST', `/api/svc/application/api/v1/applications/${id}/status`, {
        to: 'REJECTED',
      });
    }
    await api(page, 'POST', `/api/svc/job/api/v1/jobs/${job.id}/close`);
  }
});

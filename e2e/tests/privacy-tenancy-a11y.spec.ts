import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { api, otherFirmRecruiter, signIn } from '../support/auth';
import { DEMO_TENANT, PORTAL_URL } from '../support/env';

test.describe('privacy requests', () => {
  test('a firm admin logs an access request with a 30-day due date and downloads the data', async ({ page }) => {
    await signIn(page, 'avery.admin');
    const people = JSON.parse((await api(page, 'GET', '/api/svc/candidate/api/v1/candidates?limit=50')).body) as {
      id: string;
      fullName: string;
    }[];
    const drew = people.find((p) => p.fullName === 'Drew Campbell');
    test.skip(!drew, 'Drew Campbell is not in this environment');
    const res = await api(page, 'POST', '/api/svc/candidate/api/v1/privacy/requests', {
      candidateProfileId: drew!.id,
      kind: 'ACCESS',
      requesterContact: 'drew@candidates.example',
      note: 'Asked by email (e2e)',
    });
    expect(res.status).toBe(201);
    const req = JSON.parse(res.body) as { id: string; dueAt: string; receivedAt: string };
    const days = (Date.parse(req.dueAt) - Date.parse(req.receivedAt)) / 86_400_000;
    expect(Math.round(days)).toBe(30);

    await page.goto('/recruiter/privacy');
    const row = page.locator('li').filter({ hasText: 'Asked by email (e2e)' }).first();
    await expect(row).toBeVisible();
    const download = page.waitForEvent('download');
    await row.getByRole('button', { name: 'Download their data' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.json$/);
  });

  test('a recruiter tracks requests but does not see export, erase or decline', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    await page.goto('/recruiter/privacy');
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Download their data|Erase this person|Decline/ })).toHaveCount(0);
  });
});

test.describe('tenant isolation', () => {
  const OTHER = '22222222-2222-2222-2222-222222222222';

  test("another firm's recruiter sees none of this firm's jobs, people or applications", async ({ page }) => {
    // Ids from firm one, read as Riley.
    await signIn(page, 'riley.recruiter');
    const jobs = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/jobs')).body) as { id: string; tenantId: string }[];
    const people = JSON.parse((await api(page, 'GET', '/api/svc/candidate/api/v1/candidates?limit=5')).body) as { id: string }[];
    const apps = JSON.parse((await api(page, 'GET', `/api/svc/application/api/v1/jobs/${jobs[0].id}/applications`)).body) as { id: string }[];
    expect(jobs[0].tenantId).toBe(DEMO_TENANT);
    await page.context().clearCookies();

    const other = await otherFirmRecruiter(OTHER);
    await signIn(page, other.username, other.password);
    const theirJobs = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/jobs')).body) as { tenantId: string }[];
    for (const j of theirJobs) expect(j.tenantId).not.toBe(DEMO_TENANT);
    expect((await api(page, 'GET', `/api/svc/job/api/v1/jobs/${jobs[0].id}`)).status).toBe(404);
    expect((await api(page, 'GET', `/api/svc/candidate/api/v1/candidates/${people[0].id}`)).status).toBe(404);
    if (apps[0]) expect((await api(page, 'GET', `/api/svc/application/api/v1/applications/${apps[0].id}`)).status).toBe(404);
    // Ranking their database finds nobody from firm one.
    const rank = await api(page, 'POST', '/api/svc/candidate/api/v1/fit/rank', {
      required: ['Java'],
      preferred: [],
      minYears: null,
    });
    if (rank.status === 200) expect(rank.body).not.toContain('Jordan Patel');
    // Moving firm one's application is refused.
    if (apps[0]) {
      const move = await api(page, 'POST', `/api/svc/application/api/v1/applications/${apps[0].id}/status`, { to: 'REJECTED' });
      expect(move.status).toBe(404);
    }
  });
});

test.describe('accessibility (WCAG 2.1 AA, axe)', () => {
  const PAGES = [
    '/recruiter/today',
    '/recruiter/jobs',
    '/recruiter/candidates',
    '/recruiter/pipeline',
    '/recruiter/submittals',
    '/recruiter/review',
    '/recruiter/trust',
    '/recruiter/interviews',
    '/recruiter/placements',
    '/recruiter/reports',
    '/recruiter/reports/database-health',
    '/recruiter/import',
    '/recruiter/checks',
    '/recruiter/privacy',
    '/recruiter/activity',
    '/recruiter/agents',
    '/recruiter/inbox',
    '/recruiter/sourcing',
  ];

  test('recruiter screens have no serious or critical violations', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const found: string[] = [];
    for (const path of PAGES) {
      await page.goto(path, { waitUntil: 'networkidle' });
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      for (const v of r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) {
        found.push(`${path}: ${v.id} (${v.nodes.length})`);
      }
    }
    expect(found).toEqual([]);
  });

  test('the public apply page has no serious or critical violations', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const jobs = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/jobs')).body) as { id: string }[];
    await page.goto(`${PORTAL_URL}/apply/${jobs[0].id}`, { waitUntil: 'networkidle' });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical').map((v) => v.id)).toEqual([]);
  });
});

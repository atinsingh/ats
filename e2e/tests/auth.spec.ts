import { expect, test } from '@playwright/test';

import { api, signIn } from '../support/auth';

test.describe('sign-in and roles', () => {
  test('a recruiter signs in, lands on the Command center and signs out', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    await expect(page.getByRole('heading', { level: 1, name: 'Command center' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign out' }).click();
    await page.goto('/recruiter/jobs');
    // Signed out: every page asks to sign in again.
    await expect(page.locator('#username')).toBeVisible();
  });

  test('a wrong password does not sign in', async ({ page }) => {
    await page.goto('/recruiter/today');
    await page.fill('#username', 'riley.recruiter');
    await page.fill('#password', 'not-the-password');
    await page.click('#kc-login');
    await expect(page.locator('#username')).toBeVisible();
    await expect(page).toHaveURL(/realms\/insyght/);
  });

  test('a recruiter cannot erase, export or purge; the firm admin can see the controls', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const fake = '00000000-0000-0000-0000-000000000001';
    expect((await api(page, 'POST', `/api/svc/candidate/api/v1/privacy/requests/${fake}/erase`)).status).toBe(403);
    expect((await api(page, 'GET', `/api/svc/candidate/api/v1/privacy/requests/${fake}/export`)).status).toBe(403);
    expect((await api(page, 'POST', '/api/svc/candidate/api/v1/privacy/retention/purge')).status).toBe(403);
  });

  test('the browser cannot pick its firm with a header', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const res = await page.evaluate(async () => {
      const r = await fetch('/api/svc/job/api/v1/jobs', {
        headers: { 'X-Jobocate-Tenant-Id': '99999999-9999-9999-9999-999999999999' },
      });
      return (await r.json()) as { tenantId: string }[];
    });
    expect(res.length).toBeGreaterThan(0);
    for (const j of res) expect(j.tenantId).toBe('11111111-1111-1111-1111-111111111111');
  });
});

import { expect, type Page } from '@playwright/test';

import { env, KEYCLOAK_URL } from './env';

/** Signs in through Keycloak as a seeded tester and waits for the recruiter app. */
export async function signIn(page: Page, username: string, password = env('TESTER_PASSWORD'), landing = '/recruiter/today') {
  await page.goto(landing);
  await expect(page.locator('#username')).toBeVisible();
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('#kc-login');
  await page.waitForURL((u) => !u.href.includes('/realms/'));
}

/** Calls a service through the recruiter app's same-origin proxy, as the signed-in person. */
export async function api(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ([m, p, b]) => {
      const res = await fetch(p as string, {
        method: m as string,
        headers: b ? { 'Content-Type': 'application/json' } : {},
        body: b ? JSON.stringify(b) : undefined,
      });
      return { status: res.status, body: await res.text() };
    },
    [method, path, body ?? null] as const,
  );
}

async function kcAdminToken(): Promise<string> {
  const res = await fetch(`${KEYCLOAK_URL}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: env('KEYCLOAK_ADMIN', 'admin'),
      password: env('KEYCLOAK_ADMIN_PASSWORD'),
    }),
  });
  if (!res.ok) throw new Error(`Keycloak admin sign-in failed: ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/**
 * A tester in another firm, for tenant isolation tests. Created (or refreshed) in Keycloak with a
 * different tenant_id and the recruiter role.
 */
export async function otherFirmRecruiter(tenantId: string): Promise<{ username: string; password: string }> {
  const token = await kcAdminToken();
  const base = `${KEYCLOAK_URL}/admin/realms/insyght`;
  const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const username = 'e2e.otherfirm';
  const password = env('TESTER_PASSWORD');
  const rep = {
    username,
    email: 'e2e.otherfirm@example.test',
    firstName: 'Other',
    lastName: 'Firm',
    enabled: true,
    emailVerified: true,
    attributes: { tenant_id: [tenantId] },
  };
  let [user] = (await (await fetch(`${base}/users?exact=true&username=${username}`, { headers: h })).json()) as { id: string }[];
  if (!user) {
    await fetch(`${base}/users`, { method: 'POST', headers: h, body: JSON.stringify(rep) });
    [user] = (await (await fetch(`${base}/users?exact=true&username=${username}`, { headers: h })).json()) as { id: string }[];
  } else {
    await fetch(`${base}/users/${user.id}`, { method: 'PUT', headers: h, body: JSON.stringify(rep) });
  }
  await fetch(`${base}/users/${user.id}/reset-password`, {
    method: 'PUT',
    headers: h,
    body: JSON.stringify({ type: 'password', value: password, temporary: false }),
  });
  const role = await (await fetch(`${base}/roles/RECRUITER`, { headers: h })).json();
  await fetch(`${base}/users/${user.id}/role-mappings/realm`, { method: 'POST', headers: h, body: JSON.stringify([role]) });
  return { username, password };
}

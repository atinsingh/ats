import assert from 'node:assert/strict';
import { test } from 'node:test';

import { endpoints, readAuthConfig, safeNext } from '../src/lib/auth/config.ts';
import {
  SESSION_COOKIE,
  decodeJwtPayload,
  pkcePair,
  readSession,
  seal,
  sessionCookies,
  sessionFromTokens,
  toB64Url,
  unseal,
  type Session,
} from '../src/lib/auth/session.ts';

const SECRET = 'test-session-secret-at-least-32-characters';

function jwt(claims: Record<string, unknown>): string {
  const enc = (o: unknown) => toB64Url(new TextEncoder().encode(JSON.stringify(o)));
  return `${enc({ alg: 'RS256' })}.${enc(claims)}.sig`;
}

test('no issuer means local demo mode', () => {
  assert.equal(readAuthConfig({}), null);
});

test('an issuer without a long session secret is refused', () => {
  assert.throws(() => readAuthConfig({ RECRUITER_OIDC_ISSUER: 'http://kc/realms/insyght', RECRUITER_SESSION_SECRET: 'short' }));
});

test('browser goes to the public issuer, tokens come from the back channel', () => {
  const cfg = readAuthConfig({
    RECRUITER_OIDC_ISSUER: 'http://localhost:8180/realms/insyght/',
    RECRUITER_OIDC_BACKCHANNEL_ISSUER: 'http://keycloak:8180/realms/insyght',
    RECRUITER_SESSION_SECRET: SECRET,
    RECRUITER_APP_URL: 'https://test.example.com/',
  })!;
  const e = endpoints(cfg);
  assert.equal(e.authorize, 'http://localhost:8180/realms/insyght/protocol/openid-connect/auth');
  assert.equal(e.token, 'http://keycloak:8180/realms/insyght/protocol/openid-connect/token');
  assert.equal(e.callback, 'https://test.example.com/auth/callback');
  assert.equal(cfg.clientId, 'insyght-recruiter-web');
});

test('after sign-in only same-site paths are followed', () => {
  assert.equal(safeNext('/recruiter/jobs?x=1'), '/recruiter/jobs?x=1');
  assert.equal(safeNext('//evil.example.com'), '/recruiter/today');
  assert.equal(safeNext('https://evil.example.com'), '/recruiter/today');
  assert.equal(safeNext('/\\evil.example.com'), '/recruiter/today');
  assert.equal(safeNext(null), '/recruiter/today');
});

test('sealed values round-trip and resist tampering or the wrong key', async () => {
  const sealed = await seal({ a: 1 }, SECRET);
  assert.deepEqual(await unseal(sealed, SECRET), { a: 1 });
  assert.equal(await unseal(sealed, 'another-secret-that-is-also-32-chars!!'), null);
  const flipped = sealed.slice(0, -2) + (sealed.endsWith('A') ? 'BB' : 'AA');
  assert.equal(await unseal(flipped, SECRET), null);
});

test('a session built from Keycloak tokens carries firm, person and roles', () => {
  const s = sessionFromTokens(
    {
      access_token: jwt({ sub: 'u-1', tenant_id: 't-1', name: 'Riley Tester', realm_access: { roles: ['RECRUITER', 1] } }),
      refresh_token: 'r',
      expires_in: 900,
      refresh_expires_in: 1800,
    },
    1000,
  );
  assert.deepEqual(
    { ...s, accessToken: 'x' },
    { accessToken: 'x', refreshToken: 'r', expiresAt: 1900, refreshExpiresAt: 2800, userId: 'u-1', tenantId: 't-1', name: 'Riley Tester', roles: ['RECRUITER'] },
  );
});

test('an account without a firm cannot sign in', () => {
  assert.throws(() => sessionFromTokens({ access_token: jwt({ sub: 'u-1' }) }), /no firm/);
});

test('large sessions split across cookies and read back', async () => {
  const session: Session = {
    accessToken: 'a'.repeat(3000),
    refreshToken: 'r'.repeat(2000),
    expiresAt: 1,
    refreshExpiresAt: 2,
    userId: 'u',
    tenantId: 't',
    name: 'n',
    roles: ['RECRUITER'],
  };
  const pairs = await sessionCookies(session, SECRET);
  const jar = new Map(pairs.filter(([, v]) => v));
  assert.ok(Number(jar.get(SESSION_COOKIE)) >= 2);
  const back = await readSession({ get: (n) => (jar.has(n) ? { value: jar.get(n)! } : undefined) }, SECRET);
  assert.deepEqual(back, session);
});

test('PKCE challenge is the S256 of the verifier', async () => {
  const { verifier, challenge } = await pkcePair();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  assert.equal(challenge, toB64Url(digest));
  assert.ok(verifier.length >= 43);
});

test('decodes a JWT payload', () => {
  assert.equal(decodeJwtPayload(jwt({ sub: 'x' })).sub, 'x');
});

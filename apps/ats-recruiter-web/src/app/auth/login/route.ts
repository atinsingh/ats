import { NextResponse, type NextRequest } from 'next/server';

import { endpoints, readAuthConfig, safeNext } from '../../../lib/auth/config.ts';
import { LOGIN_COOKIE, cookieOptions, pkcePair, randomState, seal } from '../../../lib/auth/session.ts';

export const dynamic = 'force-dynamic';

/** Sends the person to Keycloak with a fresh PKCE verifier and state. */
export async function GET(req: NextRequest) {
  const cfg = readAuthConfig();
  if (!cfg) return NextResponse.redirect(new URL('/recruiter/today', req.url));
  const next = safeNext(req.nextUrl.searchParams.get('next'));
  const { verifier, challenge } = await pkcePair();
  const state = randomState();
  const url = new URL(endpoints(cfg).authorize);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    scope: 'openid',
    redirect_uri: endpoints(cfg).callback,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set(
    LOGIN_COOKIE,
    await seal({ verifier, state, next }, cfg.sessionSecret),
    cookieOptions(cfg.appUrl.startsWith('https:'), 600),
  );
  return res;
}

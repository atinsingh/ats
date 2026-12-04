import { NextResponse, type NextRequest } from 'next/server';

import { endpoints, readAuthConfig } from '../../../lib/auth/config.ts';
import { readSession, writeSession } from '../../../lib/auth/session.ts';

export const dynamic = 'force-dynamic';

/** Clears this app's session, then ends the Keycloak session too. */
export async function GET(req: NextRequest) {
  const cfg = readAuthConfig();
  if (!cfg) return NextResponse.redirect(new URL('/recruiter/today', req.url));
  const session = await readSession(req.cookies, cfg.sessionSecret);
  const url = new URL(endpoints(cfg).logout);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    post_logout_redirect_uri: `${cfg.appUrl}/`,
    // With the ID token Keycloak ends its session straight away instead of asking to confirm.
    ...(session?.idToken ? { id_token_hint: session.idToken } : {}),
  }).toString();
  const res = NextResponse.redirect(url);
  await writeSession(res.cookies, null, cfg.sessionSecret, cfg.appUrl.startsWith('https:'));
  return res;
}

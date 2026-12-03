import { NextResponse, type NextRequest } from 'next/server';

import { readAuthConfig, safeNext } from '../../../lib/auth/config.ts';
import { LOGIN_COOKIE, cookieOptions, sessionFromTokens, unseal, writeSession } from '../../../lib/auth/session.ts';
import { exchangeCode } from '../../../lib/auth/tokens.ts';

export const dynamic = 'force-dynamic';

type Pending = { verifier: string; state: string; next: string };

/** Keycloak sends the person back here with a code; swap it for tokens and start the session. */
export async function GET(req: NextRequest) {
  const cfg = readAuthConfig();
  if (!cfg) return NextResponse.redirect(new URL('/recruiter/today', req.url));
  const secure = cfg.appUrl.startsWith('https:');
  const fail = (why: string) => {
    const res = new NextResponse(
      `Sign-in did not finish: ${why}. Go back to ${cfg.appUrl}/auth/login to try again.`,
      { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
    res.cookies.set(LOGIN_COOKIE, '', cookieOptions(secure, 0));
    return res;
  };

  const params = req.nextUrl.searchParams;
  if (params.get('error')) return fail(params.get('error_description') ?? params.get('error')!);
  const pending = await unseal<Pending>(req.cookies.get(LOGIN_COOKIE)?.value ?? '', cfg.sessionSecret);
  const code = params.get('code');
  if (!pending || !code || params.get('state') !== pending.state) return fail('the sign-in link expired or was reused');

  let session;
  try {
    session = sessionFromTokens(await exchangeCode(cfg, code, pending.verifier));
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'the token exchange failed');
  }
  const res = NextResponse.redirect(new URL(safeNext(pending.next), cfg.appUrl));
  res.cookies.set(LOGIN_COOKIE, '', cookieOptions(secure, 0));
  await writeSession(res.cookies, session, cfg.sessionSecret, secure);
  return res;
}

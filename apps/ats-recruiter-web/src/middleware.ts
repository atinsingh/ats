import { NextResponse, type NextRequest } from 'next/server';

import { readAuthConfig } from './lib/auth/config.ts';
import { readSession, sessionCookies, sessionFromTokens, cookieOptions, type Session } from './lib/auth/session.ts';
import { refresh } from './lib/auth/tokens.ts';

/**
 * With sign-in configured, every recruiter page and proxied API call needs a session. Access tokens
 * are refreshed here, shortly before they expire, so pages always get a current one.
 */
export async function middleware(req: NextRequest) {
  const cfg = readAuthConfig();
  if (!cfg) return NextResponse.next();
  const isApi = req.nextUrl.pathname.startsWith('/api/');
  const toLogin = () =>
    isApi
      ? NextResponse.json({ error: { message: 'Sign in again.' } }, { status: 401 })
      : NextResponse.redirect(
          new URL(`/auth/login?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`, cfg.appUrl),
        );

  const now = Math.floor(Date.now() / 1000);
  let session: Session | null = await readSession(req.cookies, cfg.sessionSecret);
  if (!session || session.refreshExpiresAt <= now) return toLogin();
  if (session.expiresAt - 30 > now) return NextResponse.next();

  try {
    const previous = session;
    session = sessionFromTokens(await refresh(cfg, session.refreshToken), now);
    if (!session.idToken && previous.idToken) session.idToken = previous.idToken;
  } catch {
    return toLogin();
  }
  // Hand the fresh cookies to this request's pages and to the browser.
  const pairs = await sessionCookies(session, cfg.sessionSecret);
  for (const [name, value] of pairs) req.cookies.set(name, value);
  const res = NextResponse.next({ request: { headers: req.headers } });
  const secure = cfg.appUrl.startsWith('https:');
  for (const [name, value] of pairs) {
    res.cookies.set(name, value, cookieOptions(secure, value ? session.refreshExpiresAt - now : 0));
  }
  return res;
}

export const config = { matcher: ['/', '/recruiter/:path*', '/api/svc/:path*'] };

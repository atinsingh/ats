import { NextResponse, type NextRequest } from 'next/server';

import { crossSiteWrite } from '../../../../../lib/proxy/origin.ts';
import { readRecruiterConfig, serviceBase } from '../../../../../lib/recruiter-config.ts';

export const dynamic = 'force-dynamic';

/**
 * Same-origin pass-through from the browser to the platform services. The browser never holds a
 * token: this server adds the signed-in person's token (or, in local demo mode, the demo identity)
 * and drops any identity headers the browser sent.
 */
const PASS_HEADERS = ['content-type', 'accept', 'idempotency-key'];

async function forward(req: NextRequest, ctx: { params: Promise<{ service: string; path: string[] }> }) {
  const { service, path } = await ctx.params;
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host');
  if (crossSiteWrite({ method: req.method, origin: req.headers.get('origin'), secFetchSite: req.headers.get('sec-fetch-site'), host })) {
    return NextResponse.json({ error: { message: 'This change must be made from Insyght itself.' } }, { status: 403 });
  }
  const cfg = await readRecruiterConfig();
  const base = serviceBase(cfg, service);
  if (!base) return NextResponse.json({ error: { message: `Unknown or unset service: ${service}` } }, { status: 404 });
  if (path.some((p) => p === '..' || p === '.')) return NextResponse.json({ error: { message: 'Bad path' } }, { status: 400 });

  const target = `${base}/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const headers = new Headers(cfg.headers);
  for (const h of PASS_HEADERS) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  let res: Response;
  try {
    res = await fetch(target, { method: req.method, headers, body, cache: 'no-store', redirect: 'manual' });
  } catch {
    return NextResponse.json({ error: { message: `The ${service} service did not answer.` } }, { status: 502 });
  }
  const out = new Headers();
  const ct = res.headers.get('content-type');
  if (ct) out.set('content-type', ct);
  return new NextResponse(res.body, { status: res.status, headers: out });
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };

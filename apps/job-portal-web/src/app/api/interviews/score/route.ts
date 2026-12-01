import { NextResponse } from 'next/server';
import {
  cleanGuestScorecard,
  isLinkToken,
  linkFailureMessage,
  type GuestView,
} from '../../../../lib/interviews/interviews';
import { postInternal, readInterviewServerConfig } from '../../../../lib/interviews/server';

export const dynamic = 'force-dynamic';

/** A client interviewer sends their scorecard. Only known scorecard fields are forwarded. */
export async function POST(req: Request) {
  const cfg = readInterviewServerConfig();
  if (!cfg) return fail(503, linkFailureMessage(503));
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === 'string' ? body.token : null;
  if (!isLinkToken(token)) return fail(404, linkFailureMessage(404));

  const r = await postInternal<GuestView>(cfg, '/internal/v1/interview-guests/submit', {
    token,
    ...cleanGuestScorecard(body),
  });
  if (r.ok) return NextResponse.json(r.value, { headers: { 'Cache-Control': 'no-store' } });
  return fail(r.status === 0 ? 502 : r.status, linkFailureMessage(r.status, r.message));
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

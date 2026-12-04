import { NextResponse } from 'next/server';
import { isLinkToken, linkFailureMessage, safeTimeZone, type BookingView } from '../../../../lib/interviews/interviews';
import { postInternal, readInterviewServerConfig, type Result } from '../../../../lib/interviews/server';

export const dynamic = 'force-dynamic';

/**
 * A candidate books one of the offered times, or asks for others. Only the link token, the chosen
 * time, their time zone and an optional note are forwarded.
 */
export async function POST(req: Request) {
  const cfg = readInterviewServerConfig();
  if (!cfg) return fail(503, linkFailureMessage(503));
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === 'string' ? body.token : null;
  if (!isLinkToken(token)) return fail(404, linkFailureMessage(404));

  if (body?.action === 'decline') {
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    return answer(await postInternal<BookingView>(cfg, '/internal/v1/interview-bookings/decline', { token, reason: reason || null }));
  }
  const start = typeof body?.start === 'string' && !Number.isNaN(Date.parse(body.start)) ? body.start : null;
  if (!start) return fail(400, 'Choose a time.');
  const timeZone = safeTimeZone(typeof body?.timeZone === 'string' ? body.timeZone : null);
  return answer(await postInternal<BookingView>(cfg, '/internal/v1/interview-bookings/book', { token, start, timeZone }));
}

function answer(r: Result<BookingView>) {
  if (r.ok) return NextResponse.json(r.value, { headers: { 'Cache-Control': 'no-store' } });
  return fail(r.status === 0 ? 502 : r.status, linkFailureMessage(r.status, r.message));
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

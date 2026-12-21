import { NextResponse } from 'next/server';
import { isLinkToken, linkFailureMessage } from '../../../../lib/interviews/interviews';
import { postInternal, readInterviewServerConfig } from '../../../../lib/interviews/server';
import { cleanResponse, type ShortlistView } from '../../../../lib/shortlist/shortlist';

export const dynamic = 'force-dynamic';

/** A client answers Interview, Pass or Need more info for one person on their shortlist (IATS-239). */
export async function POST(req: Request) {
  const cfg = readInterviewServerConfig();
  if (!cfg) return fail(503, linkFailureMessage(503));
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === 'string' ? body.token : null;
  if (!isLinkToken(token)) return fail(404, linkFailureMessage(404));
  const answer = cleanResponse(body);
  if (!answer) return fail(400, 'Choose Interview, Pass or Need more info.');
  const r = await postInternal<ShortlistView>(cfg, '/internal/v1/shortlists/respond', { token, ...answer });
  if (r.ok) return NextResponse.json(r.value, { headers: { 'Cache-Control': 'no-store' } });
  return fail(r.status === 0 ? 502 : r.status, linkFailureMessage(r.status, r.message));
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

import type { Metadata } from 'next';
import { isLinkToken, linkFailureMessage, type GuestView } from '../../../../lib/interviews/interviews';
import { jobTitle, postInternal, readInterviewServerConfig } from '../../../../lib/interviews/server';
import { GuestScorecardForm } from './scorecard-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Interview scorecard',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * A client interviewer's private scorecard link (IATS-245). They see the round's focus areas and
 * rubric and send one scorecard. They never see anyone else's scores.
 */
export default async function GuestScorecardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const cfg = readInterviewServerConfig();
  let view: GuestView | null = null;
  let problem: string | null = null;
  let title: string | null = null;
  if (!cfg) problem = linkFailureMessage(503);
  else if (!isLinkToken(token)) problem = linkFailureMessage(404);
  else {
    const r = await postInternal<GuestView>(cfg, '/internal/v1/interview-guests/lookup', { token });
    if (r.ok) {
      view = r.value;
      title = await jobTitle(cfg, view.jobId);
    } else problem = linkFailureMessage(r.status, r.message);
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-jobocate-ink">
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {view ? (
          <GuestScorecardForm token={token} initial={view} jobTitle={title} />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h1 className="text-xl font-semibold">Interview scorecard</h1>
            <p className="mt-2 text-sm text-slate-600">{problem}</p>
          </div>
        )}
        <p className="mt-10 text-center text-xs text-slate-600">Powered by Insyght</p>
      </main>
    </div>
  );
}

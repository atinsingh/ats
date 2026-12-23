import type { Metadata } from 'next';
import { isLinkToken, linkFailureMessage } from '../../../lib/interviews/interviews';
import { jobTitle, postInternal, readInterviewServerConfig } from '../../../lib/interviews/server';
import type { ShortlistView } from '../../../lib/shortlist/shortlist';
import { ShortlistAnswers } from './shortlist-answers';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your shortlist',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * A client's private shortlist (IATS-239): the people a staffing firm submitted for one order.
 * The client answers Interview or Pass for each; the recruiter sees it straight away.
 */
export default async function ShortlistPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const cfg = readInterviewServerConfig();
  let view: ShortlistView | null = null;
  let problem: string | null = null;
  let title: string | null = null;
  if (!cfg) problem = linkFailureMessage(503);
  else if (!isLinkToken(token)) problem = linkFailureMessage(404);
  else {
    const r = await postInternal<ShortlistView>(cfg, '/internal/v1/shortlists/lookup', { token });
    if (r.ok) {
      view = r.value;
      title = await jobTitle(cfg, view.jobId);
    } else problem = linkFailureMessage(r.status, r.message);
  }

  return (
    <div className="min-h-dvh bg-white text-jobocate-ink">
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {view ? (
          <ShortlistAnswers token={token} initial={view} jobTitle={title} />
        ) : (
          <div className="rounded-xl bg-jobocate-soft p-6">
            <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.017em]">Your shortlist</h1>
            <p className="mt-2 text-sm text-slate-600">{problem}</p>
          </div>
        )}
        <p className="mt-10 text-center text-xs text-slate-500">Powered by Insyght</p>
      </main>
    </div>
  );
}

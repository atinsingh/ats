import type { Metadata } from 'next';
import { isLinkToken, linkFailureMessage, type BookingView } from '../../../../lib/interviews/interviews';
import { jobTitle, postInternal, readInterviewServerConfig } from '../../../../lib/interviews/server';
import { BookingForm } from './booking-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Choose your interview time',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * A candidate's private booking link (IATS-245). They choose one of the times the recruiter
 * offered, or ask for others. No account needed; the link is the key, so it is never indexed.
 */
export default async function BookInterviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const cfg = readInterviewServerConfig();
  let view: BookingView | null = null;
  let problem: string | null = null;
  let title: string | null = null;
  if (!cfg) problem = linkFailureMessage(503);
  else if (!isLinkToken(token)) problem = linkFailureMessage(404);
  else {
    const r = await postInternal<BookingView>(cfg, '/internal/v1/interview-bookings/lookup', { token });
    if (r.ok) {
      view = r.value;
      title = await jobTitle(cfg, view.jobId);
    } else problem = linkFailureMessage(r.status, r.message);
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-jobocate-ink">
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {view ? (
          <BookingForm token={token} initial={view} jobTitle={title} />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h1 className="text-xl font-semibold">Interview booking</h1>
            <p className="mt-2 text-sm text-slate-600">{problem}</p>
          </div>
        )}
        <p className="mt-10 text-center text-xs text-slate-400">Powered by Insyght</p>
      </main>
    </div>
  );
}

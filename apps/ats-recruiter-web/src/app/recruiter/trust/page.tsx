import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../components/RecruiterShell';
import { TrustReviewList } from '../../../components/trust/TrustReviewList';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import { outcomesText, reviewFailureMessage, type TrustOutcomes, type TrustReviewItem } from '../../../lib/trust/review';

export const dynamic = 'force-dynamic';

/** IATS-227: people whose Trust needs a closer look, found when their resume was read. */
export default async function TrustReviewPage() {
  const cfg = await readRecruiterConfig();
  const title = 'Trust review';
  const subtitle = 'Reasons to look closer, found as resumes arrive. Not verdicts: a person decides, and nobody is rejected.';

  if (!cfg.candidateServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <MissingConfig envName="NEXT_PUBLIC_CANDIDATE_SERVICE_URL" />
      </RecruiterShell>
    );
  }

  let items: TrustReviewItem[] | null = null;
  let problem = '';
  try {
    const res = await fetch(`${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/trust-review`, {
      headers: cfg.headers,
      cache: 'no-store',
    });
    if (res.ok) items = (await res.json()) as TrustReviewItem[];
    else problem = reviewFailureMessage(res.status);
  } catch {
    problem = reviewFailureMessage(0);
  }
  // IATS-236: the firm's own record of real concerns and false alarms. Optional: the list works without it.
  let outcomes: string | null = null;
  try {
    const res = await fetch(`${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/trust-review/outcomes`, {
      headers: cfg.headers,
      cache: 'no-store',
    });
    if (res.ok) outcomes = outcomesText((await res.json()) as TrustOutcomes);
  } catch {
    outcomes = null;
  }

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      {outcomes ? <p className="mb-4 text-sm text-muted-foreground">{outcomes}</p> : null}
      {items ? <TrustReviewList baseUrl={cfg.browser.candidate} initial={items} /> : <ErrorBanner message={problem} />}
    </RecruiterShell>
  );
}

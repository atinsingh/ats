import Link from 'next/link';
import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../../components/RecruiterShell';
import { HealthBoard } from '../../../../components/health/HealthBoard';
import { healthFailureMessage, sections, type HealthReport } from '../../../../lib/health/health';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

const back = (
  <Link
    href="/recruiter/reports"
    className="rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
  >
    All reports
  </Link>
);

/** How healthy the firm's own candidate database is: size, readability, duplicates, contact gaps, privacy. */
export default async function DatabaseHealthPage() {
  const cfg = readRecruiterConfig();
  const title = 'Database health';
  const subtitle = 'What you own, what we can read and rate, and what needs a closer look.';

  if (!cfg.candidateServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle} actions={back}>
        <MissingConfig envName="NEXT_PUBLIC_CANDIDATE_SERVICE_URL" />
      </RecruiterShell>
    );
  }

  let report: HealthReport | null = null;
  let problem = '';
  try {
    const res = await fetch(`${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/reports/database-health`, {
      headers: { 'X-Jobocate-Tenant-Id': cfg.tenantId, 'X-Jobocate-User-Id': cfg.recruiterUserId },
      cache: 'no-store',
    });
    if (res.ok) report = (await res.json()) as HealthReport;
    else problem = healthFailureMessage(res.status);
  } catch {
    problem = healthFailureMessage(0);
  }

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle} actions={back}>
      {report ? (
        <HealthBoard sections={sections(report)} generatedAt={report.generatedAt} />
      ) : (
        <ErrorBanner message={problem} />
      )}
    </RecruiterShell>
  );
}

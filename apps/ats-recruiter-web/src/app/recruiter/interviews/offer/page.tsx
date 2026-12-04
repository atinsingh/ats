import Link from 'next/link';
import type { InterviewBookingLink, InterviewKit } from '@jobocate/api-sdk';
import { EmptyState, ErrorBanner, MissingConfig, RecruiterShell } from '../../../../components/RecruiterShell';
import { OfferTimes } from '../../../../components/interviews/OfferTimes';
import { loadColleagueNames } from '../../../../lib/colleagues/names';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { interviewFailureMessage } from '../../../../lib/interviews/platform';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIRM_TIME_ZONE = 'America/Toronto';

/** Offer a candidate interview times on a private booking link (IATS-244). */
export default async function OfferTimesPage({
  searchParams,
}: {
  searchParams: Promise<{ application?: string; candidate?: string }>;
}) {
  const sp = await searchParams;
  const cfg = readRecruiterConfig();
  const title = 'Offer interview times';
  const subtitle = 'The candidate picks a time on a private link. Nothing is booked until they do.';

  if (!cfg.applicationServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <MissingConfig envName="NEXT_PUBLIC_APPLICATION_SERVICE_URL" />
      </RecruiterShell>
    );
  }
  const applicationId = sp.application && UUID.test(sp.application) ? sp.application : null;
  const candidateId = sp.candidate && UUID.test(sp.candidate) ? sp.candidate : null;
  if (!applicationId) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <EmptyState title="Start from a candidate" hint="Use “Offer interview times” on the candidate’s page." />
      </RecruiterShell>
    );
  }

  const base = cfg.applicationServiceUrl.replace(/\/$/, '');
  const headers = { 'X-Jobocate-Tenant-Id': cfg.tenantId, 'X-Jobocate-User-Id': cfg.recruiterUserId };
  async function get<T>(url: string): Promise<{ data: T | null; status: number }> {
    try {
      const res = await fetch(url, { headers, cache: 'no-store' });
      return { data: res.ok ? ((await res.json()) as T) : null, status: res.status };
    } catch {
      return { data: null, status: 0 };
    }
  }

  const [application, links, names] = await Promise.all([
    get<{ id: string; jobId: string }>(`${base}/api/v1/applications/${applicationId}`),
    get<InterviewBookingLink[]>(`${base}/api/v1/interview-bookings?applicationId=${applicationId}`),
    loadColleagueNames(cfg),
  ]);
  if (!application.data) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <ErrorBanner message={interviewFailureMessage(application.status)} />
      </RecruiterShell>
    );
  }
  const kits = await get<InterviewKit[]>(
    `${base}/api/v1/interview-kits?jobId=${encodeURIComponent(application.data.jobId)}`,
  );

  let candidateName = 'the candidate';
  if (candidateId && cfg.candidateServiceUrl) {
    const person = await get<{ fullName: string | null }>(
      `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/${candidateId}`,
    );
    if (person.data?.fullName) candidateName = person.data.fullName;
  }

  const colleagues = [...names].map(([id, name]) => ({ id, name }));
  if (!names.has(cfg.recruiterUserId)) colleagues.unshift({ id: cfg.recruiterUserId, name: 'You' });

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      <div className="flex flex-wrap gap-4 text-sm">
        {candidateId ? (
          <Link href={`/recruiter/candidates/${candidateId}`} className="text-muted-foreground hover:underline">
            Back to {candidateName}
          </Link>
        ) : null}
        <Link
          href={`/recruiter/jobs/${application.data.jobId}/interview-kits`}
          className="text-muted-foreground hover:underline"
        >
          Edit this job’s interview rounds
        </Link>
      </div>
      <OfferTimes
        baseUrl={base}
        tenantId={cfg.tenantId}
        userId={cfg.recruiterUserId}
        applicationId={applicationId}
        candidateName={candidateName}
        kits={kits.data ?? []}
        colleagues={colleagues}
        initialLinks={links.data ?? []}
        portalUrl={cfg.jobPortalUrl}
        timeZone={FIRM_TIME_ZONE}
      />
    </RecruiterShell>
  );
}

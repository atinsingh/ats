import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../components/RecruiterShell';
import { PrivacyDesk } from '../../../components/privacy/PrivacyDesk';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import {
  canDecidePrivacy,
  privacyFailureMessage,
  type DueCandidate,
  type PrivacyRequest,
  type RetentionRule,
} from '../../../lib/privacy/privacy';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Access and deletion requests, and the retention rule, for the firm's own database. */
export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ candidate?: string }> }) {
  const { candidate } = await searchParams;
  const cfg = await readRecruiterConfig();
  const title = 'Privacy';
  const subtitle = 'Answer access and deletion requests on time, and keep resumes only as long as your rule allows.';

  if (!cfg.candidateServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <MissingConfig envName="NEXT_PUBLIC_CANDIDATE_SERVICE_URL" />
      </RecruiterShell>
    );
  }

  const base = cfg.candidateServiceUrl.replace(/\/$/, '');
  const headers = cfg.headers;
  async function get<T>(path: string): Promise<{ data: T | null; status: number }> {
    try {
      const res = await fetch(`${base}${path}`, { headers, cache: 'no-store' });
      return { data: res.ok ? ((await res.json()) as T) : null, status: res.status };
    } catch {
      return { data: null, status: 0 };
    }
  }

  const wanted = candidate && UUID.test(candidate) ? candidate : null;
  const [requests, rule, due, person] = await Promise.all([
    get<PrivacyRequest[]>('/api/v1/privacy/requests?status=OPEN'),
    get<RetentionRule>('/api/v1/privacy/retention'),
    get<DueCandidate[]>('/api/v1/privacy/retention/due?limit=100'),
    wanted ? get<{ id: string; fullName: string | null }>(`/api/v1/candidates/${wanted}`) : Promise.resolve(null),
  ]);

  if (!requests.data) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <ErrorBanner message={privacyFailureMessage(requests.status)} />
      </RecruiterShell>
    );
  }

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      {wanted && !person?.data ? <ErrorBanner message="That person was not found, so no request form is shown." /> : null}
      <PrivacyDesk
        baseUrl={cfg.browser.candidate}
        tenantId={cfg.tenantId}
        userId={cfg.recruiterUserId}
        initialRequests={requests.data}
        initialRule={rule.data}
        initialDue={due.data ?? []}
        prefill={person?.data ? { id: person.data.id, name: person.data.fullName || 'this person' } : null}
        canDecide={canDecidePrivacy(cfg.session?.roles)}
      />
    </RecruiterShell>
  );
}

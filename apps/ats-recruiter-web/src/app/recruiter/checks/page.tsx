import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../components/RecruiterShell';
import { ChecksDesk } from '../../../components/checks/ChecksDesk';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import { checksFailureMessage, type Check, type Settings } from '../../../lib/checks/checks';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Person = { id: string; fullName: string | null; email: string | null };

/**
 * Background checks through the firm's partner (IATS-233). Ordering starts from a candidate's
 * application once an offer is made; this page tracks every check and walks a person through any
 * adverse action.
 */
export default async function ChecksPage({
  searchParams,
}: {
  searchParams: Promise<{ application?: string; candidate?: string; identity?: string }>;
}) {
  const sp = await searchParams;
  const cfg = await readRecruiterConfig();
  const title = 'Background checks';
  const subtitle = 'Ordered through your partner after an offer. Results inform a person; they never reject anyone.';

  if (!cfg.applicationServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <MissingConfig envName="NEXT_PUBLIC_APPLICATION_SERVICE_URL" />
      </RecruiterShell>
    );
  }

  const appBase = cfg.applicationServiceUrl.replace(/\/$/, '');
  const candBase = cfg.candidateServiceUrl?.replace(/\/$/, '') ?? null;
  const headers = cfg.headers;
  async function get<T>(url: string): Promise<{ data: T | null; status: number }> {
    try {
      const res = await fetch(url, { headers, cache: 'no-store' });
      return { data: res.ok ? ((await res.json()) as T) : null, status: res.status };
    } catch {
      return { data: null, status: 0 };
    }
  }

  const [checks, settings] = await Promise.all([
    get<Check[]>(`${appBase}/api/v1/background-checks?limit=200`),
    get<Settings>(`${appBase}/api/v1/background-checks/settings`),
  ]);
  if (!checks.data) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <ErrorBanner message={checksFailureMessage(checks.status)} />
      </RecruiterShell>
    );
  }

  // Names for the list, and the email to prefill an order. Best effort: a missing name shows as "Candidate".
  const wantedApp = sp.application && UUID.test(sp.application) ? sp.application : null;
  const wantedCandidate = sp.candidate && UUID.test(sp.candidate) ? sp.candidate : null;
  const ids = [...new Set([...checks.data.map((c) => c.candidateProfileId), ...(wantedCandidate ? [wantedCandidate] : [])])].slice(0, 60);
  const people = candBase
    ? await Promise.all(ids.map((id) => get<Person>(`${candBase}/api/v1/candidates/${id}`)))
    : [];
  const names: Record<string, string> = {};
  let prefillEmail = '';
  people.forEach((p) => {
    if (!p.data) return;
    if (p.data.fullName) names[p.data.id] = p.data.fullName;
    if (p.data.id === wantedCandidate && p.data.email) prefillEmail = p.data.email;
  });

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      <ChecksDesk
        baseUrl={cfg.browser.application}
        tenantId={cfg.tenantId}
        userId={cfg.recruiterUserId}
        initialChecks={checks.data}
        initialSettings={settings.data}
        names={names}
        prefill={
          wantedApp
            ? {
                applicationId: wantedApp,
                name: (wantedCandidate && names[wantedCandidate]) || 'this candidate',
                email: prefillEmail,
                identityOnly: sp.identity === '1',
              }
            : null
        }
      />
    </RecruiterShell>
  );
}

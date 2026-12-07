import Link from 'next/link';
import {
  JobocateHttpError,
  createJobocateClient,
  type ApplicationDetail,
  type CandidateDetail,
  type TimelineEntry,
} from '@jobocate/api-sdk';
import {
  ErrorBanner,
  MissingConfig,
  RecruiterShell,
  StatusPill,
} from '../../../../components/RecruiterShell';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { callNoteViews, type CallNoteView } from '../../../../lib/calls/call-notes';
import {
  canOfferIdentityCheck,
  identitySummary,
  type Check,
  type Tone,
} from '../../../../lib/checks/checks';
import { approvedEmails, type ApprovedEmail } from '../../../../lib/m365/m365';
import { CallNotes } from './call-notes';
import { ApprovedEmails } from './send-email';
import { ApplicationStatusActions } from './status-actions';

export const dynamic = 'force-dynamic';

const IDENTITY_TONE: Record<Tone, string> = {
  ok: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  muted: 'bg-muted text-muted-foreground',
};

export default async function CandidateDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ app?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const cfg = await readRecruiterConfig();

  if (!cfg.candidateServiceUrl) {
    return (
      <RecruiterShell title="Candidate">
        <MissingConfig
          envName="NEXT_PUBLIC_CANDIDATE_SERVICE_URL"
          example="http://localhost:8083"
        />
      </RecruiterShell>
    );
  }

  const candidateClient = createJobocateClient({
    baseUrl: cfg.candidateServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });
  const appClient = cfg.applicationServiceUrl
    ? createJobocateClient({
        baseUrl: cfg.applicationServiceUrl,
        getTenantId: () => cfg.tenantId,
        getAccessToken: () => cfg.accessToken,
      })
    : null;

  let candidate: CandidateDetail | null = null;
  let application: ApplicationDetail | null = null;
  let timeline: TimelineEntry[] = [];
  let error: string | null = null;

  try {
    candidate = await candidateClient.recruiterCandidates.get(id);
  } catch (e) {
    if (!(e instanceof JobocateHttpError && e.status === 404)) {
      error = e instanceof Error ? e.message : 'Failed to load candidate';
    }
  }

  if (sp.app && appClient) {
    try {
      application = await appClient.recruiterApplications.get(sp.app);
      timeline = await appClient.recruiterApplications.timeline(sp.app);
    } catch {
      // Tolerate missing application — recruiter can still view profile.
    }
  }

  let callNotes: CallNoteView[] = [];
  if (candidate && appClient) {
    try {
      callNotes = callNoteViews(
        await appClient.aiArtifacts.listForSubject('CANDIDATE_PROFILE', id, 100),
      );
    } catch {
      // Notes are extra: the profile still shows without them.
    }
  }

  // Approved candidate emails for this application, sendable from the recruiter's Outlook (IATS-249).
  let emails: ApprovedEmail[] = [];
  let mailboxConnected = false;
  if (application && appClient) {
    try {
      const drafts = await appClient.aiArtifacts.listForSubject('APPLICATION', application.id, 50);
      const ids = drafts.filter((d) => d.status === 'APPROVED').map((d) => d.id);
      const [sentIds, m365] = await Promise.all([
        ids.length
          ? appClient.m365.sent(ids).catch(() => [] as string[])
          : Promise.resolve([] as string[]),
        appClient.m365.status().catch(() => null),
      ]);
      emails = approvedEmails(drafts, sentIds ?? []);
      mailboxConnected = m365?.connected === true;
    } catch {
      emails = [];
    }
  }

  // Identity check status for this application (IATS-248). Extra: the page shows without it.
  let identity: { text: string; tone: Tone; active: boolean } | null = null;
  if (application && cfg.applicationServiceUrl) {
    try {
      const res = await fetch(
        `${cfg.applicationServiceUrl.replace(/\/$/, '')}/api/v1/background-checks?applicationId=${application.id}&limit=20`,
        { headers: cfg.headers, cache: 'no-store' },
      );
      if (res.ok) identity = identitySummary((await res.json()) as Check[]);
    } catch {
      identity = null;
    }
  }

  if (!candidate) {
    return (
      <RecruiterShell title="Candidate not found">
        <Link href="/recruiter/jobs" className="text-sm text-foreground hover:underline">
          ← Back
        </Link>
      </RecruiterShell>
    );
  }

  return (
    <RecruiterShell
      title={candidate.fullName || 'Candidate'}
      subtitle={candidate.headline ?? candidate.email}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {application ? <StatusPill status={application.status} /> : null}
          {application && (application.status === 'OFFERED' || application.status === 'HIRED') ? (
            <Link
              href={`/recruiter/checks?application=${application.id}&candidate=${candidate.id}`}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Background check
            </Link>
          ) : null}
          {application && canOfferIdentityCheck(application.status) && !identity?.active ? (
            <Link
              href={`/recruiter/checks?application=${application.id}&candidate=${candidate.id}&identity=1`}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Verify identity
            </Link>
          ) : null}
          {application ? (
            <>
              <Link
                href={`/recruiter/interviews/offer?application=${application.id}&candidate=${candidate.id}`}
                className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
              >
                Offer interview times
              </Link>
              <Link
                href={`/recruiter/interviews/debrief?application=${application.id}&candidate=${candidate.id}`}
                className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
              >
                Interview debrief
              </Link>
            </>
          ) : null}
          <Link
            href={`/recruiter/privacy?candidate=${candidate.id}`}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
          >
            Privacy request
          </Link>
        </div>
      }
    >
      {error ? <ErrorBanner message={error} /> : null}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          {application && cfg.applicationServiceUrl ? (
            <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Current application</h2>
                <Link
                  href={`/recruiter/jobs/${application.jobId}/applications`}
                  className="text-sm text-muted-foreground hover:underline"
                >
                  View pipeline →
                </Link>
              </div>
              {identity ? (
                <p
                  className={`mt-2 inline-block rounded-full px-2 py-0.5 text-caption ${IDENTITY_TONE[identity.tone]}`}
                >
                  {identity.text}
                </p>
              ) : application && canOfferIdentityCheck(application.status) ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Identity not checked yet. Before the final interview you can ask Certn to confirm
                  this is the person who applied.
                </p>
              ) : null}
              <p className="mt-1 text-sm text-muted-foreground">
                Job:{' '}
                <Link
                  href={`/recruiter/jobs/${application.jobId}`}
                  className="font-medium text-foreground hover:underline"
                >
                  {application.jobTitle ?? application.jobId}
                </Link>
              </p>
              {application.coverLetterText ? (
                <details className="mt-3 rounded-lg bg-background p-3 text-sm">
                  <summary className="cursor-pointer text-foreground">Cover letter</summary>
                  <p className="mt-2 whitespace-pre-wrap text-foreground">
                    {application.coverLetterText}
                  </p>
                </details>
              ) : null}
              <div className="mt-4">
                <ApplicationStatusActions
                  apiBase={cfg.browser.application}
                  tenantId={cfg.tenantId}
                  applicationId={application.id}
                  current={application.status}
                />
              </div>
            </div>
          ) : null}

          {cfg.applicationServiceUrl ? (
            <>
              <ApprovedEmails
                apiBase={cfg.browser.application}
                tenantId={cfg.tenantId}
                emails={emails}
                candidateEmail={candidate.email ?? null}
                jobTitle={application?.jobTitle ?? null}
                connected={mailboxConnected}
              />
              <CallNotes
                apiBase={cfg.browser.application}
                tenantId={cfg.tenantId}
                candidateId={candidate.id}
                applicationId={application?.id ?? null}
                jobId={application?.jobId ?? null}
                notes={callNotes}
              />
            </>
          ) : null}

          {candidate.summary ? (
            <Section title="Summary">
              <p className="whitespace-pre-wrap text-sm text-foreground">{candidate.summary}</p>
            </Section>
          ) : null}

          {timeline.length > 0 ? (
            <Section title="Timeline">
              <ol className="space-y-3 text-sm" role="list">
                {timeline.map((t) => (
                  <li key={t.id} className="rounded-lg border border-border bg-card p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      {new Date(t.createdAt).toLocaleString()}
                    </p>
                    <p className="mt-1 font-medium text-foreground">{t.summary ?? t.entryType}</p>
                    {t.fromValue || t.toValue ? (
                      <p className="text-xs text-muted-foreground">
                        {t.fromValue ?? '—'} → {t.toValue ?? '—'}
                        {t.actorRole ? ` · ${t.actorRole.toLowerCase()}` : ''}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </Section>
          ) : null}
        </div>

        <aside className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="text-base font-semibold">Profile</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <Row label="Email" value={candidate.email} />
              <Row
                label="Location"
                value={
                  [candidate.locationCity, candidate.locationRegion, candidate.locationCountry]
                    .filter(Boolean)
                    .join(', ') || '—'
                }
              />
              <Row
                label="Visibility"
                value={candidate.visibility ? humanize(candidate.visibility) : '—'}
              />
              <Row
                label="Availability"
                value={candidate.availability ? humanize(candidate.availability) : '—'}
              />
              <Row label="Searchable" value={candidate.consentSearchable ? 'Yes' : 'No'} />
            </dl>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="text-base font-semibold">Resume</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Resumes load via the candidate-service detail endpoint. Wire the viewer next.
            </p>
          </div>
        </aside>
      </div>
    </RecruiterShell>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{value}</dd>
    </div>
  );
}

/** TENANT_ONLY -> "tenant only". */
function humanize(value: string) {
  return value.replaceAll('_', ' ').toLowerCase();
}

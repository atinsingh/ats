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
import { ApplicationStatusActions } from './status-actions';
import { Button, Card } from '@jobocate/ui';

export const dynamic = 'force-dynamic';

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

  // Resume text and the job's title come from the same server-side, firm-scoped calls the review
  // workspace uses (IATS-257). Each can fail on its own without hiding the profile.
  type ResumeText = { fileName: string | null; parserStatus: string | null; text: string | null };
  let resume: ResumeText | null = null;
  let resumeProblem: string | null = null;
  try {
    const r = await fetch(`${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/${encodeURIComponent(id)}/resume`, { headers: cfg.headers, cache: 'no-store' });
    if (r.ok) resume = (await r.json()) as ResumeText;
    else if (r.status !== 404) resumeProblem = 'The resume could not be loaded.';
  } catch {
    resumeProblem = 'The resume could not be loaded.';
  }
  let jobTitle = application?.jobTitle ?? null;
  if (application && !jobTitle && cfg.jobServiceUrl) {
    try {
      const r = await fetch(`${cfg.jobServiceUrl.replace(/\/$/, '')}/api/v1/jobs/${encodeURIComponent(application.jobId)}`, { headers: cfg.headers, cache: 'no-store' });
      if (r.ok) jobTitle = ((await r.json()) as { title?: string }).title ?? null;
    } catch {
      /* fall back below */
    }
  }
  const reviewHref = application ? `/recruiter/applications?job=${application.jobId}&view=active&app=${application.id}` : null;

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
          {reviewHref ? (
            <Button asChild size="sm">
              <Link href={reviewHref}>Review application</Link>
            </Button>
          ) : null}
          {application && (application.status === 'OFFERED' || application.status === 'HIRED') ? (
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/recruiter/checks?application=${application.id}&candidate=${candidate.id}`}
              >
                Background check
              </Link>
            </Button>
          ) : null}
          {application ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/recruiter/interviews/offer?application=${application.id}&candidate=${candidate.id}`}
                >
                  Offer interview times
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/recruiter/interviews/debrief?application=${application.id}&candidate=${candidate.id}`}
                >
                  Interview debrief
                </Link>
              </Button>
            </>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link href={`/recruiter/privacy?candidate=${candidate.id}`}>Privacy request</Link>
          </Button>
        </div>
      }
    >
      {error ? <ErrorBanner message={error} /> : null}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          {application && cfg.applicationServiceUrl ? (
            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Current application</h2>
                <Link href={reviewHref ?? '#'} className="text-sm text-muted-foreground hover:underline">
                  Open in the review queue →
                </Link>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Job:{' '}
                <Link
                  href={`/recruiter/jobs/${application.jobId}`}
                  className="font-medium text-foreground hover:underline"
                >
                  {jobTitle ?? 'This job'}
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
            </Card>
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
          <Card className="p-5">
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
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-semibold">Resume</h2>
            {resume?.text && resume.parserStatus === 'PARSED' ? (
              <>
                <p className="mt-1 text-xs text-muted-foreground">{resume.fileName}</p>
                <pre className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap font-sans text-sm text-foreground">{resume.text}</pre>
                {reviewHref ? (
                  <Link href={reviewHref} className="mt-2 inline-block text-sm font-medium text-foreground hover:underline">
                    Check it against the job’s requirements →
                  </Link>
                ) : null}
              </>
            ) : resume ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {resume.fileName ?? 'The file'} could not be read, so its text is not shown and nothing was checked. Ask the candidate for a text-based copy.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{resumeProblem ?? 'No resume on file.'}</p>
            )}
          </Card>
        </aside>
      </div>
    </RecruiterShell>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </Card>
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

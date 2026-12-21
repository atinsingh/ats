import Link from 'next/link';
import {
  JobocateHttpError,
  createJobocateClient,
  type ApplicationDetail,
  type CandidateDetail,
  type PlacementRecord,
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
import { canSubmit } from '../../../../lib/submittals/form';
import { loadSubmittals } from '../../../../lib/live/loaders';
import {
  askedQuestion,
  formatBillRate,
  repliesWaiting,
  replyStep,
  STATUS_LABEL,
} from '../../../../lib/submittals/submittals';
import { formatDate } from '../../../../lib/placements/placements';
import { AnswerClient } from '../../../../components/submittals/AnswerClient';
import { RecordReply } from '../../../../components/submittals/RecordReply';
import { StepPanel } from '../../../../components/steps/StepPanel';
import { localDay } from '../../../../lib/interviews/interviews';
import { loadStepsAbout } from '../../../../lib/steps/live';
import { RecordPlacement } from './record-placement';
import { ApplicationStatusActions } from './status-actions';
import { SubmitToClient } from './submit-to-client';
import { Button, Card } from '@jobocate/ui';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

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
  // Resume text and the job's title come from the same server-side, firm-scoped calls the review
  // workspace uses (IATS-257). Each can fail on its own without hiding the profile.
  type ResumeText = { fileName: string | null; parserStatus: string | null; text: string | null };
  let resume: ResumeText | null = null;
  let resumeProblem: string | null = null;
  try {
    const r = await fetch(
      `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/${encodeURIComponent(id)}/resume`,
      { headers: cfg.headers, cache: 'no-store' },
    );
    if (r.ok) resume = (await r.json()) as ResumeText;
    else if (r.status !== 404) resumeProblem = 'The resume could not be loaded.';
  } catch {
    resumeProblem = 'The resume could not be loaded.';
  }
  let jobTitle = application?.jobTitle ?? null;
  let jobClientId: string | null = null;
  if (application && cfg.jobServiceUrl) {
    try {
      const r = await fetch(
        `${cfg.jobServiceUrl.replace(/\/$/, '')}/api/v1/jobs/${encodeURIComponent(application.jobId)}`,
        { headers: cfg.headers, cache: 'no-store' },
      );
      if (r.ok) {
        const job = (await r.json()) as { title?: string; organizationId?: string | null };
        jobTitle = job.title ?? jobTitle;
        jobClientId = job.organizationId ?? null;
      }
    } catch {
      /* fall back below */
    }
  }
  // What the client has said about them on this job, and what that asks of you.
  const submittals = application ? ((await loadSubmittals(cfg, application.id)) ?? []) : [];
  const reply = repliesWaiting(submittals)[0];
  // Before a time is booked the next step is offering times, not moving the stage.
  const suggested =
    reply && (reply.status !== 'interview' || reply.bookedAt) ? replyStep(reply)!.to : undefined;
  // One open submittal per application: the service refuses a second until the client passes.
  const openSubmittal = submittals.some(
    (x) => x.status !== 'client-passed' && x.status !== 'withdrawn',
  );

  // "none" is a hired person with nothing recorded yet; null means it could not be checked.
  let placement: PlacementRecord | 'none' | null = null;
  let accepted: { billRate?: number | null; payRate?: number | null } = {};
  if (application?.status === 'HIRED' && appClient) {
    try {
      const [placed, all] = await Promise.all([
        appClient.placements.list(200),
        appClient.submittals.list({ limit: 200 }),
      ]);
      placement = placed.find((p) => p.applicationId === application.id) ?? 'none';
      accepted = all.find((s) => s.applicationId === application.id && s.billRate) ?? {};
    } catch {
      placement = null;
    }
  }
  const reviewHref = application
    ? `/recruiter/applications?job=${application.jobId}&view=active&app=${application.id}`
    : null;

  // Clients for "Submit to a client". A failure only hides the client list, never the page.
  let clients: { id: string; name: string; channel: string }[] = [];
  if (application && canSubmit(application.status) && cfg.jobServiceUrl) {
    try {
      const jobs = createJobocateClient({
        baseUrl: cfg.jobServiceUrl,
        getTenantId: () => cfg.tenantId,
        getAccessToken: () => cfg.accessToken,
      });
      clients = (await jobs.clients.list()).map((c) => ({
        id: c.id,
        name: c.name,
        channel: c.channel,
      }));
    } catch {
      clients = [];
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

  const steps = await loadStepsAbout(cfg, 'CANDIDATE', candidate.id);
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
          {application && canOfferIdentityCheck(application.status) && !identity?.active ? (
            <Link
              href={`/recruiter/checks?application=${application.id}&candidate=${candidate.id}&identity=1`}
              className="rounded-full border border-foreground px-4 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Verify identity
            </Link>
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

      <div className="grid gap-6 items-start lg:grid-cols-[24rem_minmax(0,1fr)]">
        {/* Who they are and what to do, beside the resume you are reading. */}
        <div className="space-y-6">
          <StepPanel
            apiBase={cfg.browser.application}
            tenantId={cfg.tenantId}
            subjectType="CANDIDATE"
            subjectId={candidate.id}
            steps={steps}
            today={localDay(new Date(), FIRM_TIME_ZONE)}
          />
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

          {application && cfg.applicationServiceUrl ? (
            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Current application</h2>
                <Link
                  href={reviewHref ?? '#'}
                  className="text-sm text-muted-foreground hover:underline"
                >
                  Open in the review queue →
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
              {submittals.length ? (
                <ul className="mt-4 divide-y divide-border border-t border-border">
                  {submittals.map((s) => (
                    <li key={s.id} className="flex flex-col items-start gap-1 py-3 text-sm">
                      <p>
                        <span className="font-medium">{s.client}</span>
                        <span className="text-muted-foreground">
                          , {STATUS_LABEL[s.status].toLowerCase()}, {formatBillRate(s.billRate)}
                        </span>
                      </p>
                      {s.latest ? <p>{s.latest}</p> : null}
                      {s.bookedAt ? (
                        <p className="text-muted-foreground">
                          Interview booked for{' '}
                          {new Date(s.bookedAt).toLocaleString('en-US', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: FIRM_TIME_ZONE,
                          })}
                        </p>
                      ) : null}
                      {s === reply ? (
                        <p className="rounded-md bg-warning-soft px-3 py-2 text-warning">
                          {replyStep(s)!.text}
                        </p>
                      ) : null}
                      {askedQuestion(s) ? (
                        <AnswerClient
                          apiBase={cfg.browser.application}
                          tenantId={cfg.tenantId}
                          submittalId={s.id}
                          candidate={s.candidate}
                          client={s.client}
                          question={s.latest}
                        />
                      ) : ['client-reviewing', 'interview', 'offer'].includes(s.status) ? (
                        <RecordReply
                          apiBase={cfg.browser.application}
                          tenantId={cfg.tenantId}
                          submittalId={s.id}
                          candidate={s.candidate}
                          client={s.client}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {placement === 'none' ? (
                <div className="mt-4 border-t border-border pt-4">
                  <RecordPlacement
                    apiBase={cfg.browser.application}
                    tenantId={cfg.tenantId}
                    applicationId={application.id}
                    billRate={accepted.billRate}
                    payRate={accepted.payRate}
                    clientId={submittals.length ? undefined : (jobClientId ?? undefined)}
                  />
                </div>
              ) : placement ? (
                <p className="mt-4 border-t border-border pt-4 text-sm">
                  Placed from {formatDate(placement.startDate)} to {formatDate(placement.endDate)}.{' '}
                  <Link href="/recruiter/placements" className="font-medium underline">
                    See placements
                  </Link>
                </p>
              ) : null}
              <div className="mt-4">
                <ApplicationStatusActions
                  apiBase={cfg.browser.application}
                  tenantId={cfg.tenantId}
                  applicationId={application.id}
                  current={application.status}
                  suggested={suggested}
                />
              </div>
              {canSubmit(application.status) && !openSubmittal ? (
                <div className="mt-5 border-t border-border pt-4">
                  <SubmitToClient
                    apiBase={cfg.browser.application}
                    tenantId={cfg.tenantId}
                    applicationId={application.id}
                    clients={clients}
                    jobClientId={jobClientId}
                  />
                </div>
              ) : null}
            </Card>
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
        </div>

        <div className="space-y-6">
          <Card className="bg-card p-6 shadow-card sm:p-8">
            <h2 className="text-section-title">Resume</h2>
            {resume?.text && resume.parserStatus === 'PARSED' ? (
              <>
                <p className="mt-1 text-xs text-muted-foreground">{resume.fileName}</p>
                <ResumeText text={resume.text} />
                {reviewHref ? (
                  <Link
                    href={reviewHref}
                    className="mt-2 inline-block text-sm font-medium text-foreground hover:underline"
                  >
                    Check it against the job’s requirements →
                  </Link>
                ) : null}
              </>
            ) : resume ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {resume.fileName ?? 'The file'} could not be read, so its text is not shown and
                nothing was checked. Ask the candidate for a text-based copy.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                {resumeProblem ?? 'No resume on file.'}
              </p>
            )}
          </Card>

          {candidate.summary ? (
            <Section title="Summary">
              <p className="whitespace-pre-wrap text-sm text-foreground">{candidate.summary}</p>
            </Section>
          ) : null}

          {timeline.length > 0 ? (
            <Section title="Timeline">
              <ol className="space-y-3 text-sm" role="list">
                {timeline.map((t) => (
                  <li key={t.id}>
                    <p className="text-caption text-muted-foreground">
                      {new Date(t.createdAt).toLocaleString('en-US', { timeZone: FIRM_TIME_ZONE })}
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
      </div>
    </RecruiterShell>
  );
}

/** The resume as written; its own capital-letter headings are set as headings to read faster. */
function ResumeText({ text }: { text: string }) {
  return (
    <div className="mt-4 max-w-prose text-[15px] leading-6">
      {text.split('\n').map((line, i) => (
        <p
          key={i}
          className={
            /^[A-Z][A-Z &/]{3,}$/.test(line.trim())
              ? 'mt-5 font-bold'
              : 'min-h-3 whitespace-pre-wrap break-words'
          }
        >
          {line}
        </p>
      ))}
    </div>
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

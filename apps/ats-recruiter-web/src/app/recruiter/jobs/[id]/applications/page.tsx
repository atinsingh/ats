import Link from 'next/link';
import {
  JobocateHttpError,
  createJobocateClient,
  type ApplicationDetail,
  type Job,
} from '@jobocate/api-sdk';
import {
  EmptyState,
  ErrorBanner,
  MissingConfig,
  RecruiterShell,
  StatusPill,
} from '../../../../../components/RecruiterShell';
import { readRecruiterConfig } from '../../../../../lib/recruiter-config';
import { jobDate, sourceLabel } from '../../../../../lib/jobs/display';
import {
  applicantsFitRequest,
  fitLine,
  fitsById,
  sortApplicants,
} from '../../../../../lib/applicants/applicants';
import { trustText, type FitResult } from '../../../../../lib/vault/vault';
import {
  Badge,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

export const dynamic = 'force-dynamic';

const PIPELINE_STAGES: Array<ApplicationDetail['status']> = [
  'APPLIED',
  'SCREENING',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'INTERVIEWED',
  'OFFERED',
  'HIRED',
];

export default async function JobApplicationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; sort?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const view = sp.view === 'list' ? 'list' : 'kanban';
  const sort = sp.sort === 'fit' ? 'fit' : 'newest';

  const cfg = await readRecruiterConfig();
  if (!cfg.applicationServiceUrl || !cfg.jobServiceUrl) {
    return (
      <RecruiterShell title="Applicants">
        <MissingConfig
          envName="NEXT_PUBLIC_APPLICATION_SERVICE_URL"
          example="http://localhost:8084"
        />
      </RecruiterShell>
    );
  }

  const jobClient = createJobocateClient({
    baseUrl: cfg.jobServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });
  const appClient = createJobocateClient({
    baseUrl: cfg.applicationServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });

  let job: Job | null = null;
  let apps: ApplicationDetail[] = [];
  let error: string | null = null;
  try {
    [job, apps] = await Promise.all([
      jobClient.jobs.get(id),
      appClient.recruiterApplications.listForJob(id),
    ]);
  } catch (e) {
    if (e instanceof JobocateHttpError && e.status === 404) {
      apps = [];
    } else {
      error = e instanceof Error ? e.message : 'Failed to load applicants';
    }
  }

  // Names, Fit and Trust for every applicant in one call (IATS-221). Advice only: a failure leaves
  // the board as it was, and nobody is hidden or moved out of their stage.
  let fits = new Map<string, FitResult>();
  const fitReq = job
    ? applicantsFitRequest(job.skills, job.experienceMinYears ?? null, apps)
    : null;
  if (fitReq && cfg.candidateServiceUrl) {
    try {
      const res = await fetch(
        `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/fit/candidates`,
        {
          method: 'POST',
          headers: { ...cfg.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(fitReq),
          cache: 'no-store',
        },
      );
      if (res.ok) fits = fitsById((await res.json()) as FitResult[]);
    } catch {
      // Candidate service unreachable: show the board without names, Fit or Trust.
    }
  }
  // A score from an unreadable resume says nothing about the person (IATS-257 Fit audit): show
  // "Resume not read" and "Trust: not checked" instead of a 0 and "no flags".
  const unread = new Set<string>();
  if (cfg.candidateServiceUrl && apps.length) {
    try {
      const res = await fetch(
        `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/summaries`,
        {
          method: 'POST',
          headers: { ...cfg.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ids: [...new Set(apps.map((a) => a.candidateProfileId))].slice(0, 500),
          }),
          cache: 'no-store',
        },
      );
      if (res.ok) {
        for (const c of (await res.json()) as Array<{ id: string; parserStatus: string | null }>) {
          if (c.parserStatus !== 'PARSED') unread.add(c.id);
        }
      }
    } catch {
      // Leave the labels as they are; the review workspace shows the unreadable state itself.
    }
  }
  for (const idUnread of unread) {
    const f = fits.get(idUnread);
    if (f)
      fits.set(idUnread, {
        ...f,
        trustLevel: null,
        missingInformation: [
          'Fit not measured: the resume could not be read',
          ...f.missingInformation,
        ],
      });
  }
  apps = sortApplicants(apps, fits, view === 'list' ? sort : 'newest');

  return (
    <RecruiterShell
      title={`Applicants — ${job?.title ?? id}`}
      subtitle={`${apps.length} candidate${apps.length === 1 ? '' : 's'}`}
      actions={
        <div className="flex items-center gap-2">
          <Link
            href={`/recruiter/applications?job=${id}`}
            className="inline-flex h-control-sm items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Review applications
          </Link>
          <div className="flex gap-1 rounded-full border border-border bg-card p-1">
            <Link
              href={`/recruiter/jobs/${id}/applications?view=kanban`}
              className={
                view === 'kanban'
                  ? 'rounded-full bg-primary px-4 py-1 text-sm font-medium text-primary-foreground'
                  : 'rounded-full px-4 py-1 text-sm font-medium text-foreground hover:bg-muted'
              }
            >
              Kanban
            </Link>
            <Link
              href={`/recruiter/jobs/${id}/applications?view=list`}
              className={
                view === 'list'
                  ? 'rounded-full bg-primary px-4 py-1 text-sm font-medium text-primary-foreground'
                  : 'rounded-full px-4 py-1 text-sm font-medium text-foreground hover:bg-muted'
              }
            >
              List
            </Link>
          </div>
        </div>
      }
    >
      {error ? <ErrorBanner message={error} /> : null}

      {apps.length === 0 && !error ? (
        <EmptyState
          title="No applicants yet"
          hint="Share the public job link to start receiving applications."
        />
      ) : view === 'kanban' ? (
        <KanbanBoard apps={apps} fits={fits} />
      ) : (
        <ApplicantsTable apps={apps} fits={fits} jobId={id} sort={sort} />
      )}
      {fits.size > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Fit and Trust are suggestions from the resume text, not decisions. A person decides who
          moves forward.
        </p>
      ) : null}
    </RecruiterShell>
  );
}

const TONE: Record<'danger' | 'warning' | 'muted' | 'ok', string> = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  muted: 'bg-muted text-muted-foreground',
  ok: 'bg-success-soft text-success',
};

/** Every "review" entry point opens the same workspace, on this application. */
function reviewHref(a: ApplicationDetail): string {
  return `/recruiter/applications?job=${a.jobId}&view=active&app=${a.id}`;
}

function applicantName(a: ApplicationDetail, f: FitResult | undefined): string {
  return f?.fullName?.trim() || `Candidate ${a.candidateProfileId.slice(0, 8)}`;
}

function TrustChip({ f }: { f: FitResult | undefined }) {
  if (!f) return null;
  const t = trustText(f.trustLevel);
  return <Badge className={TONE[t.tone]}>{t.label}</Badge>;
}

function KanbanBoard({ apps, fits }: { apps: ApplicationDetail[]; fits: Map<string, FitResult> }) {
  const grouped = groupByStage(apps);
  return (
    <div className="grid auto-cols-[16rem] grid-flow-col gap-3 overflow-x-auto pb-4">
      {PIPELINE_STAGES.map((stage) => {
        const stageApps = grouped[stage] ?? [];
        return (
          <section
            key={stage}
            aria-label={stage}
            className="flex h-fit max-h-[70vh] flex-col gap-2 rounded-xl border border-border bg-muted p-3"
          >
            <header className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {stage.replace('_', ' ').toLowerCase()}
              </h2>
              <Badge variant="outline">{stageApps.length}</Badge>
            </header>
            <ul className="space-y-2 overflow-y-auto pr-1" role="list">
              {stageApps.map((a) => (
                <li key={a.id}>
                  <Card asChild>
                    <Link href={reviewHref(a)} className="block p-3 hover:shadow-md">
                      <p className="text-sm font-medium text-foreground">
                        {applicantName(a, fits.get(a.candidateProfileId))}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Applied {jobDate(a.appliedAt, FIRM_TIME_ZONE)}
                      </p>
                      {fitLine(fits.get(a.candidateProfileId)) ? (
                        <p className="mt-1 text-xs text-foreground">
                          {fitLine(fits.get(a.candidateProfileId))}
                        </p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-1">
                        <StatusPill status={a.status} />
                        <TrustChip f={fits.get(a.candidateProfileId)} />
                      </div>
                    </Link>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ApplicantsTable({
  apps,
  fits,
  jobId,
  sort,
}: {
  apps: ApplicationDetail[];
  fits: Map<string, FitResult>;
  jobId: string;
  sort: 'fit' | 'newest';
}) {
  return (
    <Card className="overflow-hidden">
      <Table className="min-w-full">
        <TableHeader className="bg-background text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <TableRow>
            <TableHead className="px-4 py-3">Candidate</TableHead>
            <TableHead className="px-4 py-3">
              <Link
                href={`/recruiter/jobs/${jobId}/applications?view=list&sort=${sort === 'fit' ? 'newest' : 'fit'}`}
                className="hover:underline"
                aria-label={sort === 'fit' ? 'Sort by newest' : 'Sort by Fit'}
              >
                Fit {sort === 'fit' ? '↓' : ''}
              </Link>
            </TableHead>
            <TableHead className="px-4 py-3">Trust</TableHead>
            <TableHead className="px-4 py-3">Source</TableHead>
            <TableHead className="px-4 py-3">Applied</TableHead>
            <TableHead className="px-4 py-3">Status</TableHead>
            <TableHead className="px-4 py-3" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {apps.map((a) => (
            <TableRow key={a.id} className="hover:bg-muted">
              <TableCell className="px-4 py-3">
                <Link
                  href={`/recruiter/candidates/${a.candidateProfileId}?app=${a.id}`}
                  className="font-medium text-foreground hover:underline"
                >
                  {applicantName(a, fits.get(a.candidateProfileId))}
                </Link>
              </TableCell>
              <TableCell className="px-4 py-3 text-foreground">
                {fitLine(fits.get(a.candidateProfileId)) ??
                  (fits
                    .get(a.candidateProfileId)
                    ?.missingInformation[0]?.startsWith('Fit not measured: the resume')
                    ? 'Resume not read'
                    : '—')}
              </TableCell>
              <TableCell className="px-4 py-3">
                <TrustChip f={fits.get(a.candidateProfileId)} />
              </TableCell>
              <TableCell className="px-4 py-3 text-foreground">{sourceLabel(a.source)}</TableCell>
              <TableCell className="px-4 py-3 text-foreground">
                {jobDate(a.appliedAt, FIRM_TIME_ZONE)}
              </TableCell>
              <TableCell className="px-4 py-3">
                <StatusPill status={a.status} />
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                <Link
                  href={reviewHref(a)}
                  className="text-sm font-medium text-foreground hover:underline"
                >
                  Review →
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function groupByStage(apps: ApplicationDetail[]): Record<string, ApplicationDetail[]> {
  return apps.reduce<Record<string, ApplicationDetail[]>>((acc, a) => {
    (acc[a.status] ??= []).push(a);
    return acc;
  }, {});
}

import Link from 'next/link';
import { createJobocateClient, type ApplicationDetail, type Job } from '@jobocate/api-sdk';

import {
  EmptyState,
  ErrorBanner,
  MissingConfig,
  Pager,
  RecruiterShell,
} from '../../../components/RecruiterShell';
import { STAGES, STAGE_LABEL, STALL_DAYS, summarizePipeline } from '../../../lib/pipeline/summary';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import {
  Badge,
  Card,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

export const dynamic = 'force-dynamic';

const MAX_JOBS = 25;

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const title = 'Pipeline';
  const subtitle = 'Every open job, stage by stage. Stalled people are where to act first.';
  const cfg = await readRecruiterConfig();
  if (!cfg.jobServiceUrl || !cfg.applicationServiceUrl) {
    return (
      <RecruiterShell title={title} subtitle={subtitle}>
        <MissingConfig
          envName={
            cfg.jobServiceUrl
              ? 'NEXT_PUBLIC_APPLICATION_SERVICE_URL'
              : 'NEXT_PUBLIC_JOB_SERVICE_URL'
          }
          example={cfg.jobServiceUrl ? 'http://localhost:8084' : 'http://localhost:8082'}
        />
      </RecruiterShell>
    );
  }

  const jobsClient = createJobocateClient({
    baseUrl: cfg.jobServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });
  const appsClient = createJobocateClient({
    baseUrl: cfg.applicationServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });

  let jobs: Job[] = [];
  try {
    jobs = await jobsClient.jobs.listForRecruiter({
      status: 'PUBLISHED',
      limit: MAX_JOBS,
      offset: (page - 1) * MAX_JOBS,
    });
  } catch (e) {
    return (
      <RecruiterShell title={title} subtitle={subtitle}>
        <ErrorBanner
          message={`Could not load jobs: ${e instanceof Error ? e.message : 'unknown error'}`}
        />
      </RecruiterShell>
    );
  }

  if (jobs.length === 0 && page === 1) {
    return (
      <RecruiterShell title={title} subtitle={subtitle}>
        <EmptyState title="No open jobs" hint="Publish a job and its pipeline shows up here." />
      </RecruiterShell>
    );
  }

  // One request per job, in parallel. A failing job is reported in its row, not hidden.
  const settled = await Promise.allSettled(
    jobs.map((j) => appsClient.recruiterApplications.listForJob(j.id)),
  );
  const appsByJob: Record<string, ApplicationDetail[] | Error> = {};
  settled.forEach((r, i) => {
    appsByJob[jobs[i]!.id] =
      r.status === 'fulfilled'
        ? r.value
        : r.reason instanceof Error
          ? r.reason
          : new Error(String(r.reason));
  });
  const { rows, totals } = summarizePipeline(jobs, appsByJob);
  const failed = rows.filter((r) => r.error).length;

  return (
    <RecruiterShell title={title} subtitle={subtitle}>
      {failed ? (
        <ErrorBanner
          message={`${failed} of ${rows.length} jobs could not load their applications. Their rows show why.`}
        />
      ) : null}
      <Card asChild>
        <section aria-label="Pipeline by job" className="mt-4 overflow-x-auto">
          <Table className="min-w-[760px]">
            <TableCaption className="sr-only">
              Applications per stage for each open job. Stalled means no update for {STALL_DAYS} or
              more days.
            </TableCaption>
            <TableHeader>
              <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                <TableHead scope="col" className="px-4 py-3 font-semibold">
                  Job
                </TableHead>
                {STAGES.map((s) => (
                  <TableHead key={s} scope="col" className="px-3 py-3 text-right font-semibold">
                    {STAGE_LABEL[s]}
                  </TableHead>
                ))}
                <TableHead scope="col" className="px-4 py-3 text-right font-semibold">
                  Stalled
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.jobId}>
                  <th scope="row" className="px-4 py-1.5 text-left font-medium">
                    <Link
                      href={`/recruiter/jobs/${encodeURIComponent(r.jobId)}/applications`}
                      className="inline-flex min-h-target items-center hover:underline"
                    >
                      {r.title}
                    </Link>
                  </th>
                  {r.error ? (
                    <TableCell colSpan={STAGES.length + 1} className="px-4 py-3 text-danger">
                      Could not load: {r.error}
                    </TableCell>
                  ) : (
                    <>
                      {STAGES.map((s) => (
                        <TableCell
                          key={s}
                          className={`px-3 py-1.5 text-right tabular-nums ${r.counts[s] ? '' : 'text-muted-foreground'}`}
                        >
                          {r.counts[s] ? (
                            <span className="inline-flex min-w-9 justify-center rounded-md bg-selected px-2 py-1 font-semibold">
                              {r.counts[s]}
                            </span>
                          ) : (
                            <span aria-label="0">–</span>
                          )}
                        </TableCell>
                      ))}
                      <TableCell className="px-4 py-3 text-right tabular-nums">
                        {r.stalled ? (
                          <Badge variant="warning" className="rounded-sm font-semibold">
                            {r.stalled}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground" aria-label="0">
                            –
                          </span>
                        )}
                      </TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="border-t border-border font-semibold">
                <th scope="row" className="px-4 py-3 text-left">
                  {page > 1 || jobs.length === MAX_JOBS ? 'These jobs' : 'All open jobs'}
                </th>
                {STAGES.map((s) => (
                  <TableCell key={s} className="px-3 py-3 text-right tabular-nums">
                    {totals.counts[s]}
                  </TableCell>
                ))}
                <TableCell className="px-4 py-3 text-right tabular-nums">
                  {totals.stalled}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </section>
      </Card>
      <p className="mt-3 text-caption text-muted-foreground">
        Stalled: still in play with no update for {STALL_DAYS} or more days. Rejected, withdrawn and
        expired applications are left out.
      </p>
      <Pager
        page={page}
        more={jobs.length === MAX_JOBS}
        href={(n) => `/recruiter/pipeline?page=${n}`}
      />
    </RecruiterShell>
  );
}

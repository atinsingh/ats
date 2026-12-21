import Link from 'next/link';
import { JobocateHttpError, createJobocateClient, type Job } from '@jobocate/api-sdk';
import {
  EmptyState,
  ErrorBanner,
  MissingConfig,
  Pager,
  RecruiterShell,
  StatusPill,
} from '../../../components/RecruiterShell';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import {
  byWaiting,
  daysAgo,
  employmentLabel,
  jobStats,
  openFor,
  type JobStats,
} from '../../../lib/jobs/summary';
import {
  Button,
  Card,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

type SP = { status?: string; q?: string; page?: string };

/** One application-service call per job, so a page stays small. */
const PAGE_SIZE = 50;

export const dynamic = 'force-dynamic';

export default async function JobsListPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const cfg = await readRecruiterConfig();
  if (!cfg.jobServiceUrl) {
    return (
      <RecruiterShell title="Jobs">
        <MissingConfig envName="NEXT_PUBLIC_JOB_SERVICE_URL" example="http://localhost:8082" />
      </RecruiterShell>
    );
  }

  const client = createJobocateClient({
    baseUrl: cfg.jobServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });

  const q = (sp.q ?? '').trim().slice(0, 80);
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const pageHref = (n: number) =>
    `/recruiter/jobs?${new URLSearchParams({ ...(sp.status && { status: sp.status }), ...(q && { q }), page: String(n) })}`;
  let jobs: Job[] = [];
  let error: string | null = null;
  try {
    jobs = await client.jobs.listForRecruiter({
      status: (sp.status as Job['status']) || undefined,
      q,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    });
  } catch (e) {
    if (e instanceof JobocateHttpError && e.status === 404) {
      jobs = [];
    } else {
      error = e instanceof Error ? e.message : 'Failed to load jobs';
    }
  }

  // Per-job counts from application-service; a job shows "–" when they can't be loaded.
  const stats = new Map<string, JobStats>();
  if (cfg.applicationServiceUrl && jobs.length) {
    const apps = createJobocateClient({
      baseUrl: cfg.applicationServiceUrl,
      getTenantId: () => cfg.tenantId,
      getAccessToken: () => cfg.accessToken,
    });
    await Promise.all(
      jobs.map(async (j) => {
        try {
          stats.set(
            j.id,
            jobStats(await apps.recruiterApplications.listForJob(j.id, { limit: 500 })),
          );
        } catch {
          /* leave this job without counts */
        }
      }),
    );
  }
  // Newest first across pages; on a page, the jobs with people waiting lead.
  const shown = byWaiting(jobs, (j) => stats.get(j.id)?.needsReview ?? 0);
  const now = new Date();
  const waitingTotal = [...stats.values()].reduce((n, s) => n + s.needsReview, 0);

  return (
    <RecruiterShell
      title="Jobs"
      subtitle={
        waitingTotal
          ? `${waitingTotal} ${waitingTotal === 1 ? 'person is' : 'people are'} waiting for review on these jobs. They come first.`
          : 'Every job at your firm, newest first.'
      }
      actions={
        <Button asChild>
          <Link href="/recruiter/jobs/new">+ New job</Link>
        </Button>
      }
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Job status" className="flex flex-wrap gap-2">
          <StatusFilterChip current={sp.status} value="" label="All" q={sp.q} />
          <StatusFilterChip current={sp.status} value="DRAFT" label="Draft" q={sp.q} />
          <StatusFilterChip current={sp.status} value="PUBLISHED" label="Published" q={sp.q} />
          <StatusFilterChip current={sp.status} value="CLOSED" label="Closed" q={sp.q} />
        </nav>
        <form role="search" className="flex items-center gap-2" action="/recruiter/jobs">
          {sp.status ? <input type="hidden" name="status" value={sp.status} /> : null}
          <Label htmlFor="jobs-q" className="sr-only">
            Find a job
          </Label>
          <Input
            id="jobs-q"
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="Title, client or place"
            className="sm:w-64"
          />
          <Button type="submit" variant="outline">
            Find
          </Button>
        </form>
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      {jobs.length === 0 && !error && !q && page === 1 ? (
        <EmptyState
          title="No jobs yet"
          hint="Create your first job to start receiving applications."
          cta={
            <Button asChild>
              <Link href="/recruiter/jobs/new">+ New job</Link>
            </Button>
          }
        />
      ) : shown.length === 0 && !error ? (
        <EmptyState
          title="No jobs match"
          hint={
            q ? `Nothing matches “${q}”. Try a shorter word.` : 'There are no jobs on this page.'
          }
          cta={
            <Button asChild variant="outline">
              <Link href={sp.status ? `/recruiter/jobs?status=${sp.status}` : '/recruiter/jobs'}>
                Show all jobs
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          <ul role="list" aria-label="Jobs" className="flex flex-col gap-3 sm:hidden">
            {shown.map((j) => {
              const st = stats.get(j.id);
              return (
                <li key={j.id}>
                  <Card className="flex flex-col gap-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        href={`/recruiter/jobs/${j.id}`}
                        className="font-medium text-foreground hover:underline"
                      >
                        {j.title}
                      </Link>
                      <StatusPill status={j.status} />
                    </div>
                    <p className="text-caption text-muted-foreground">
                      {[
                        j.department,
                        j.location ?? composeLocation(j),
                        employmentLabel(j.employmentType),
                      ]
                        .filter(Boolean)
                        .join(' · ') || '–'}
                    </p>
                    {st ? (
                      <p className="text-sm">
                        {st.inProgress} in progress of {st.total} · last activity{' '}
                        {daysAgo(st.lastActivity, now)}
                      </p>
                    ) : null}
                    {st?.needsReview ? (
                      <Button asChild size="sm" className="min-h-target self-start">
                        <Link href={`/recruiter/applications?job=${j.id}&view=needs-review`}>
                          Review {st.needsReview} waiting
                        </Link>
                      </Button>
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ul>
          <Card className="hidden overflow-hidden sm:block">
            <Table className="min-w-[760px]">
              <TableHeader className="bg-background text-left text-caption text-muted-foreground">
                <TableRow>
                  <TableHead scope="col" className="px-4 py-3">
                    Job
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3">
                    Status
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3 text-right">
                    Waiting for review
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3 text-right">
                    In progress
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3">
                    Last activity
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3">
                    Open for
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((j) => {
                  const st = stats.get(j.id);
                  const where = [
                    j.location ?? composeLocation(j),
                    employmentLabel(j.employmentType),
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <TableRow key={j.id} className="hover:bg-muted">
                      <th scope="row" className="px-4 py-3 text-left font-normal">
                        <Link
                          href={`/recruiter/jobs/${j.id}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {j.title}
                        </Link>
                        <p className="text-caption text-muted-foreground">
                          {[j.department, where].filter(Boolean).join(' · ') || '–'}
                        </p>
                      </th>
                      <TableCell className="px-4 py-3">
                        <StatusPill status={j.status} />
                      </TableCell>
                      <TableCell className="px-4 py-1.5 text-right tabular-nums">
                        {st === undefined ? (
                          '–'
                        ) : st.needsReview ? (
                          <Link
                            href={`/recruiter/applications?job=${j.id}&view=needs-review`}
                            className="inline-flex min-h-target items-center justify-end gap-1 font-semibold text-foreground underline-offset-4 hover:underline"
                            aria-label={`Review ${st.needsReview} waiting for ${j.title}`}
                          >
                            {st.needsReview} <span aria-hidden="true">→</span>
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">0</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-1.5 text-right tabular-nums">
                        {st === undefined ? '–' : st.inProgress}
                        {st ? (
                          <span className="block text-caption text-muted-foreground">
                            of {st.total}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-4 py-1.5 whitespace-nowrap">
                        {daysAgo(st?.lastActivity, now)}
                      </TableCell>
                      <TableCell className="px-4 py-1.5 whitespace-nowrap">
                        {j.status === 'PUBLISHED' ? openFor(j.publishedAt, now) : '–'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
      <Pager page={page} more={jobs.length === PAGE_SIZE} href={pageHref} />
    </RecruiterShell>
  );
}

function StatusFilterChip({
  current,
  value,
  label,
  q,
}: {
  current?: string;
  value: string;
  label: string;
  q?: string;
}) {
  const isActive = (current ?? '') === value;
  const params = new URLSearchParams();
  if (value) params.set('status', value);
  if (q) params.set('q', q);
  const qs = params.toString();
  const href = qs ? `/recruiter/jobs?${qs}` : '/recruiter/jobs';
  return (
    <Link
      href={href}
      aria-current={isActive ? 'page' : undefined}
      className={
        isActive
          ? 'inline-flex min-h-target items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground'
          : 'inline-flex min-h-target items-center rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted'
      }
    >
      {label}
    </Link>
  );
}

function composeLocation(j: Job): string | null {
  const parts = [j.locationCity, j.locationRegion, j.locationCountry].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

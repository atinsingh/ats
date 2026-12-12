import Link from 'next/link';
import { JobocateHttpError, createJobocateClient, type Job } from '@jobocate/api-sdk';
import {
  EmptyState,
  ErrorBanner,
  MissingConfig,
  RecruiterShell,
  StatusPill,
} from '../../../components/RecruiterShell';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@jobocate/ui';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const cfg = await readRecruiterConfig();
  if (!cfg.jobServiceUrl) {
    return (
      <RecruiterShell title="Dashboard">
        <MissingConfig envName="NEXT_PUBLIC_JOB_SERVICE_URL" example="http://localhost:8082" />
      </RecruiterShell>
    );
  }

  const client = createJobocateClient({
    baseUrl: cfg.jobServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });

  let jobs: Job[] = [];
  let error: string | null = null;
  try {
    jobs = await client.jobs.listForRecruiter({ limit: 25 });
  } catch (e) {
    if (e instanceof JobocateHttpError && e.status === 404) {
      jobs = [];
    } else {
      error = e instanceof Error ? e.message : 'Failed to load jobs';
    }
  }

  const counts = countByStatus(jobs);
  const recent = jobs.slice(0, 5);

  return (
    <RecruiterShell title="Dashboard" subtitle="Hiring across your tenant — at a glance.">
      {error ? <ErrorBanner message={error} /> : null}

      <section aria-label="Hiring summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Published" value={counts.PUBLISHED ?? 0} />
        <StatCard label="Draft" value={counts.DRAFT ?? 0} />
        <StatCard label="Closed" value={counts.CLOSED ?? 0} />
        <StatCard label="Total" value={jobs.length} />
      </section>

      <section className="mt-8 grid gap-6 lg:grid-cols-2">
        <TitledCard title="Recent jobs">
          {recent.length === 0 ? (
            <EmptyState
              title="No jobs yet"
              hint="Create your first job to start receiving applications."
              cta={
                <Button asChild>
                  <Link href="/recruiter/jobs/new">+ New job</Link>
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border" role="list">
              {recent.map((j) => (
                <li key={j.id} className="flex items-center justify-between py-3">
                  <div>
                    <Link
                      href={`/recruiter/jobs/${j.id}`}
                      className="font-medium text-foreground hover:text-foreground"
                    >
                      {j.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {j.location ?? composeLocation(j)}
                      {j.employmentType ? ` · ${j.employmentType}` : ''}
                    </p>
                  </div>
                  <StatusPill status={j.status} />
                </li>
              ))}
            </ul>
          )}
        </TitledCard>

        <TitledCard title="Tips">
          <ul className="space-y-3 text-sm text-foreground">
            <li>
              <span className="font-medium">Publish thoughtfully:</span> jobs need a title,
              description, and employment type before publishing.
            </li>
            <li>
              <span className="font-medium">Pipelines:</span> assign each job to a pipeline so
              candidates flow through your stages.
            </li>
            <li>
              <span className="font-medium">Close, don&apos;t delete:</span> closing keeps history
              while removing the role from public search.
            </li>
          </ul>
        </TitledCard>
      </section>
    </RecruiterShell>
  );
}

function countByStatus(jobs: Job[]): Record<string, number> {
  return jobs.reduce<Record<string, number>>((acc, j) => {
    acc[j.status] = (acc[j.status] ?? 0) + 1;
    return acc;
  }, {});
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-semibold">{value}</p>
    </Card>
  );
}

function TitledCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="p-5 sm:p-5">
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-5 pt-0 sm:p-5 sm:pt-0">{children}</CardContent>
    </Card>
  );
}

function composeLocation(j: Job): string {
  return [j.locationCity, j.locationRegion, j.locationCountry].filter(Boolean).join(', ');
}

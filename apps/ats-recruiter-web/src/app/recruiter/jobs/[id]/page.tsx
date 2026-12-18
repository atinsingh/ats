import Link from 'next/link';
import { JobocateHttpError, createJobocateClient, type Job } from '@jobocate/api-sdk';
import {
  ErrorBanner,
  MissingConfig,
  RecruiterShell,
  StatusPill,
} from '../../../../components/RecruiterShell';
import { checkJobOrder, orderCheckSummary } from '../../../../lib/jobs/order-quality';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { applyLink, employmentLabel, jobDate, remoteLabel } from '../../../../lib/jobs/display';
import { ApplyLinkPanel } from './apply-link';
import { JobActions } from './job-actions';
import { RequestedByPanel, type PicOption } from './pic';
import { ROLE_LABEL } from '../../../../lib/accounts/account';
import { Button, Card } from '@jobocate/ui';

const FIRM_TIME_ZONE = 'America/Toronto';

export const dynamic = 'force-dynamic';

export default async function JobDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ publishError?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const cfg = await readRecruiterConfig();

  if (!cfg.jobServiceUrl) {
    return (
      <RecruiterShell title="Job">
        <MissingConfig envName="NEXT_PUBLIC_JOB_SERVICE_URL" example="http://localhost:8082" />
      </RecruiterShell>
    );
  }

  const client = createJobocateClient({
    baseUrl: cfg.jobServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });

  let job: Job | null = null;
  let error: string | null = null;
  try {
    job = await client.jobs.get(id);
  } catch (e) {
    if (e instanceof JobocateHttpError && e.status === 404) {
      return (
        <RecruiterShell title="Job not found">
          <Link href="/recruiter/jobs" className="text-sm text-foreground hover:underline">
            ← Back to jobs
          </Link>
        </RecruiterShell>
      );
    }
    error = e instanceof Error ? e.message : 'Failed to load job';
  }

  if (error || !job) {
    return (
      <RecruiterShell title="Job">
        <ErrorBanner message={error ?? 'Failed to load job'} />
      </RecruiterShell>
    );
  }

  const check = checkJobOrder(job);

  // Who gave this requisition (its PIC) and the client's contacts to choose from (IATS-259).
  // Extra: the page still shows when either call fails.
  let picOptions: PicOption[] = [];
  let pic: { id: string; name: string; detail: string } | null = null;
  let picReceivedAt: string | null = null;
  try {
    const [by, contacts] = await Promise.all([
      client.clients.requestedBy(job.id).catch(() => null),
      job.organizationId
        ? client.clients.contacts(job.organizationId).catch(() => [])
        : Promise.resolve([]),
    ]);
    picOptions = contacts
      .filter((c) => c.active)
      .map((c) => ({ id: c.id, label: `${c.fullName}${c.title ? `, ${c.title}` : ''}` }));
    if (by?.contact) {
      pic = {
        id: by.contact.id,
        name: by.contact.fullName,
        detail: [by.contact.title, ROLE_LABEL[by.contact.role]].filter(Boolean).join(' · '),
      };
      picReceivedAt = by.receivedAt;
    }
  } catch {
    picOptions = [];
  }
  const link = applyLink(cfg.jobPortalUrl, job.id, job.status);

  return (
    <RecruiterShell
      title={job.title}
      subtitle={[job.department, composeLocation(job)].filter(Boolean).join(' · ')}
      actions={
        <>
          <Button asChild>
            <Link href={`/recruiter/jobs/${job.id}/vault`}>Find in your database</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/recruiter/jobs/${job.id}/applications`}>View applicants</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/recruiter/jobs/${job.id}/interview-kits`}>Interview rounds</Link>
          </Button>
          <StatusPill status={job.status} />
        </>
      }
    >
      {sp.publishError ? (
        <div className="mb-6 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
          Job saved as draft. Publishing failed — make sure title, description, and employment type
          are filled in.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="About">{job.description ?? <Empty />}</Section>
          <Section title="Responsibilities">{job.responsibilities ?? <Empty />}</Section>
          <Section title="Qualifications">{job.qualifications ?? <Empty />}</Section>
          {job.skills && job.skills.length > 0 ? (
            <Card className="p-5">
              <h2 className="text-base font-semibold">Skills</h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {job.skills.map((s) => (
                  <li
                    key={s}
                    className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-6">
          <RequestedByPanel
            apiBase={cfg.browser.job}
            tenantId={cfg.tenantId}
            jobId={job.id}
            clientId={job.organizationId ?? null}
            options={picOptions}
            current={pic}
            receivedAt={picReceivedAt}
          />
          <Card asChild>
            <section aria-label="Job order check" className="p-5">
              <h2 className="text-base font-semibold">Job order check</h2>
              <p className="mt-1 text-sm text-muted-foreground">{orderCheckSummary(check)}</p>
              {check.gaps.length ? (
                <ul className="mt-3 space-y-3 text-sm">
                  {check.gaps.map((g) => (
                    <li key={g.label}>
                      <span
                        className={
                          g.tone === 'fix'
                            ? 'rounded-sm bg-warning-soft px-2 py-0.5 text-caption font-semibold text-warning'
                            : 'rounded-sm bg-info-soft px-2 py-0.5 text-caption font-semibold text-info'
                        }
                      >
                        {g.label}
                      </span>
                      <p className="mt-1 text-foreground">{g.ask}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </Card>
          <Card className="p-5">
            <h2 className="text-base font-semibold">Details</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <Row label="Status" value={<StatusPill status={job.status} />} />
              <Row label="Employment" value={employmentLabel(job.employmentType)} />
              <Row label="Remote" value={remoteLabel(job.remotePolicy)} />
              <Row
                label="Salary"
                value={
                  job.salaryMinCents && job.salaryMaxCents
                    ? `${(job.salaryMinCents / 100).toLocaleString()} – ${(job.salaryMaxCents / 100).toLocaleString()} ${job.currencyCode ?? ''}`
                    : '—'
                }
              />
              <Row
                label="Experience"
                value={
                  job.experienceMinYears != null
                    ? `${job.experienceMinYears}–${job.experienceMaxYears ?? '?'} years`
                    : '—'
                }
              />
              <Row label="Slug" value={job.slug ?? '—'} />
              <Row label="Published" value={jobDate(job.publishedAt, FIRM_TIME_ZONE)} />
            </dl>
          </Card>
          {link ? <ApplyLinkPanel url={link} /> : null}
          <JobActions
            apiBase={cfg.browser.job}
            tenantId={cfg.tenantId}
            jobId={job.id}
            status={job.status}
          />
        </aside>
      </div>
    </RecruiterShell>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
        {children}
      </div>
    </Card>
  );
}

function Empty() {
  return <span className="text-muted-foreground">Not provided</span>;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{value}</dd>
    </div>
  );
}

function composeLocation(j: Job): string {
  return [j.locationCity, j.locationRegion, j.locationCountry].filter(Boolean).join(', ');
}

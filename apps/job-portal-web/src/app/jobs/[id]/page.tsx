import Link from 'next/link';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';
import { ConfigMissingNotice } from '../../../components/portal/ConfigMissingNotice';
import { FOCUS, PortalShell } from '../../../components/portal/PortalShell';
import { isJobId } from '../../../lib/apply/apply';
import { lookupApplyTarget, readApplyServerConfig } from '../../../lib/apply/server';
import { employmentLabel, remoteLabel, salaryText } from '../../../lib/jobs/labels';
import { readPortalServerConfig } from '../../../lib/portal-config';

type JobPayload = {
  title?: string;
  description?: string | null;
  responsibilities?: string;
  qualifications?: string;
  location?: string | null;
  locationCity?: string;
  locationRegion?: string;
  locationCountry?: string;
  employmentType?: string | null;
  remotePolicy?: string | null;
  salaryMinCents?: number;
  salaryMaxCents?: number;
  currencyCode?: string;
  skills?: string[];
};

export const dynamic = 'force-dynamic';

/**
 * The published job. Visitors have no account, so this reads it the way the apply link does, with
 * the portal's own token. Without that token (a laptop in demo mode) it asks job-service directly.
 */
async function loadJob(id: string): Promise<JobPayload | null | 'unavailable'> {
  if (!isJobId(id)) return null;
  const portal = readApplyServerConfig();
  if (portal) {
    try {
      return await lookupApplyTarget(portal, id);
    } catch {
      return 'unavailable';
    }
  }
  const cfg = readPortalServerConfig();
  if (!cfg.jobServiceUrl) return 'unavailable';
  try {
    const client = createJobocateClient({
      baseUrl: cfg.jobServiceUrl,
      getTenantId: () => cfg.tenantId,
    });
    return (await client.jobs.get(id)) as JobPayload;
  } catch (e) {
    return e instanceof JobocateHttpError && e.status === 404 ? null : 'unavailable';
  }
}

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!readPortalServerConfig().jobServiceUrl) {
    return (
      <PortalShell>
        <ConfigMissingNotice envName="JOB_SERVICE_URL" example="http://localhost:8082" />
      </PortalShell>
    );
  }

  const job = await loadJob(id);
  if (!job || job === 'unavailable') {
    return (
      <PortalShell>
        <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.017em]">
          {job ? 'This job could not be loaded' : 'This job is closed'}
        </h1>
        <p className="mt-2 text-jobocate-muted">
          {job
            ? 'Something went wrong on our side. Reload the page to try again.'
            : 'It was filled or taken down, or the link is wrong.'}
        </p>
        <Link
          href="/jobs"
          className="mt-4 inline-flex min-h-11 items-center font-semibold text-jobocate-action underline underline-offset-4"
        >
          See open jobs
        </Link>
      </PortalShell>
    );
  }

  const location =
    job.location ??
    [job.locationCity, job.locationRegion, job.locationCountry].filter(Boolean).join(', ');
  const facts = [
    location,
    job.employmentType ? employmentLabel(job.employmentType) : '',
    job.remotePolicy ? remoteLabel(job.remotePolicy) : '',
    salaryText(job.salaryMinCents, job.salaryMaxCents, job.currencyCode),
  ].filter(Boolean);

  return (
    <PortalShell
      band={
        <>
          <h1 className="max-w-4xl text-balance text-[28px] font-semibold leading-9 tracking-[-0.017em]">
            {job.title}
          </h1>
          <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-lg">
            {facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <Link
            href={`/jobs/${id}/apply`}
            className={`mt-5 inline-flex min-h-12 items-center rounded-full bg-jobocate-ink px-8 text-white transition-colors hover:bg-jobocate-actionHover ${FOCUS}`}
          >
            Apply for this job
          </Link>
        </>
      }
    >
      <article className="flex max-w-2xl flex-col gap-8">
        {job.description ? <Section title="About the role" body={job.description} /> : null}
        {job.responsibilities ? (
          <Section title="What you will do" body={job.responsibilities} />
        ) : null}
        {job.qualifications ? <Section title="What you need" body={job.qualifications} /> : null}
        {job.skills?.length ? <Section title="Skills" body={job.skills.join(', ')} /> : null}
        <Link
          href="/jobs"
          className="inline-flex min-h-11 items-center self-start font-semibold text-jobocate-action underline underline-offset-4"
        >
          See all open jobs
        </Link>
      </article>
    </PortalShell>
  );
}

function Section({ title, body }: { title: string; body: string }) {
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 whitespace-pre-wrap text-lg leading-relaxed">{body}</p>
    </section>
  );
}

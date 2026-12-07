import { createJobocateClient, type ApplicationDetail, type Job } from '@jobocate/api-sdk';

import { applicantsFitRequest, fitsById } from '../../../../lib/applicants/applicants';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { auditRows, toCsv } from '../../../../lib/reports/selection-audit';
import type { FitResult } from '../../../../lib/vault/vault';

export const dynamic = 'force-dynamic';

/** Jobs covered per export; the newest first. */
const MAX_JOBS = 100;
/** Applications read per job. */
const MAX_APPS_PER_JOB = 500;

/**
 * Selection record for a bias audit, as CSV (IATS-242). Tenant and identity come from the signed-in
 * session through readRecruiterConfig, the same as every recruiter page; the middleware already
 * requires sign-in for /recruiter. Read-only.
 */
export async function GET() {
  const cfg = await readRecruiterConfig();
  if (!cfg.jobServiceUrl || !cfg.applicationServiceUrl) {
    return Response.json({ error: { message: 'Job and application services are not configured.' } }, { status: 503 });
  }
  const client = (baseUrl: string) =>
    createJobocateClient({ baseUrl, getTenantId: () => cfg.tenantId, getAccessToken: () => cfg.accessToken });
  const jobsApi = client(cfg.jobServiceUrl);
  const appsApi = client(cfg.applicationServiceUrl);

  let jobs: Job[];
  try {
    jobs = (await jobsApi.jobs.listForRecruiter({ limit: MAX_JOBS })).slice(0, MAX_JOBS);
  } catch {
    return Response.json({ error: { message: 'Could not reach the job service. Try again shortly.' } }, { status: 502 });
  }

  const apps: ApplicationDetail[] = [];
  const fitsByJob = new Map<string, Map<string, FitResult>>();
  const fitUrl = cfg.candidateServiceUrl ? `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/fit/candidates` : null;
  let truncated = jobs.length >= MAX_JOBS;
  const settled = await Promise.allSettled(
    jobs.map(async (job) => {
      const forJob = await appsApi.recruiterApplications.listForJob(job.id, { limit: MAX_APPS_PER_JOB });
      if (forJob.length >= MAX_APPS_PER_JOB) truncated = true;
      apps.push(...forJob);
      const body = applicantsFitRequest(job.skills, job.experienceMinYears ?? null, forJob);
      if (!fitUrl || !body?.requirements) return;
      const res = await fetch(fitUrl, {
        method: 'POST',
        headers: { ...cfg.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      });
      // A failed score call would leave scores blank and look like "not scored": fail instead.
      if (!res.ok) throw new Error(`Fit scoring failed for job ${job.id}: ${res.status}`);
      fitsByJob.set(job.id, fitsById((await res.json()) as FitResult[]));
    }),
  );
  if (settled.some((s) => s.status === 'rejected')) {
    // A partial record would mislead an auditor: fail the whole export instead.
    return Response.json({ error: { message: 'Some applications could not be read. Try again shortly.' } }, { status: 502 });
  }

  const csv = toCsv(auditRows(jobs, apps, fitsByJob));
  const day = new Date().toISOString().slice(0, 10);
  // Say plainly when the record hit a limit, so an auditor never takes a part for the whole.
  const name = truncated ? `selection-record-${day}-partial.csv` : `selection-record-${day}.csv`;
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'X-Selection-Record-Complete': truncated ? 'false' : 'true',
      'Cache-Control': 'no-store',
    },
  });
}

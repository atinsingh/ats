/**
 * Server-side calls behind the public apply link. They use the internal token from server env,
 * so the browser never sees it, and the tenant always comes from the published job, never from
 * the request.
 */

export type ApplyTarget = {
  jobId: string;
  tenantId: string;
  title: string;
  description: string | null;
  location: string | null;
  employmentType: string | null;
  remotePolicy: string | null;
};

export type ApplyServerConfig = {
  jobServiceUrl: string;
  candidateServiceUrl: string;
  applicationServiceUrl: string;
  internalToken: string;
};

/** The apply link's server settings, or null when any is missing. */
export function readApplyServerConfig(): ApplyServerConfig | null {
  const jobServiceUrl = clean(process.env.JOB_SERVICE_URL ?? process.env.NEXT_PUBLIC_JOB_SERVICE_URL);
  const candidateServiceUrl = clean(
    process.env.CANDIDATE_SERVICE_URL ?? process.env.NEXT_PUBLIC_CANDIDATE_SERVICE_URL,
  );
  const applicationServiceUrl = clean(
    process.env.APPLICATION_SERVICE_URL ?? process.env.NEXT_PUBLIC_APPLICATION_SERVICE_URL,
  );
  const internalToken = process.env.JOBOCATE_INTERNAL_TOKEN?.trim();
  if (!jobServiceUrl || !candidateServiceUrl || !applicationServiceUrl || !internalToken) return null;
  return { jobServiceUrl, candidateServiceUrl, applicationServiceUrl, internalToken };
}

/** The published job behind a link, or null when it is unknown, closed or unreachable. */
export async function lookupApplyTarget(
  cfg: ApplyServerConfig,
  jobId: string,
): Promise<ApplyTarget | null> {
  const res = await fetch(
    `${cfg.jobServiceUrl}/internal/v1/jobs/${encodeURIComponent(jobId)}/apply-target`,
    { headers: { Authorization: `Bearer ${cfg.internalToken}` }, cache: 'no-store' },
  );
  if (!res.ok) return null;
  return (await res.json()) as ApplyTarget;
}

export type IntakeResult = {
  candidateProfileId: string;
  resumeId: string;
  profileCreated: boolean;
  replayed: boolean;
};

export type StepResult<T> = { ok: true; value: T } | { ok: false; status: number };

/** Sends the applicant's details and resume to the vault for the job's firm. */
export async function sendToIntake(
  cfg: ApplyServerConfig,
  target: ApplyTarget,
  form: FormData,
): Promise<StepResult<IntakeResult>> {
  const res = await fetch(`${cfg.candidateServiceUrl}/internal/v1/intake/resumes`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.internalToken}`,
      'X-Jobocate-Tenant-Id': target.tenantId,
    },
    body: form,
    cache: 'no-store',
  });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, value: (await res.json()) as IntakeResult };
}

/** Creates the application for the job in the job's firm. */
export async function createApplication(
  cfg: ApplyServerConfig,
  target: ApplyTarget,
  body: {
    candidateProfileId: string;
    resumeId: string;
    source: string;
    sourceDetail: string | null;
    idempotencyKey: string | null;
  },
): Promise<StepResult<{ id: string }>> {
  const res = await fetch(`${cfg.applicationServiceUrl}/internal/v1/applications`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.internalToken}`,
      'X-Jobocate-Tenant-Id': target.tenantId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ jobId: target.jobId, ...body }),
    cache: 'no-store',
  });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, value: (await res.json()) as { id: string } };
}

function clean(v: string | undefined): string | null {
  const t = v?.trim();
  return t ? t.replace(/\/$/, '') : null;
}

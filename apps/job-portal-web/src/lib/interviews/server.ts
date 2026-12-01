/**
 * Server-side calls behind the portal's interview links. The internal token stays in server env,
 * the link token travels in the request body (never a backend URL), and the firm always comes from
 * the link row on the service side.
 */

export type InterviewServerConfig = {
  applicationServiceUrl: string;
  jobServiceUrl: string | null;
  internalToken: string;
};

export function readInterviewServerConfig(): InterviewServerConfig | null {
  const applicationServiceUrl = clean(
    process.env.APPLICATION_SERVICE_URL ?? process.env.NEXT_PUBLIC_APPLICATION_SERVICE_URL,
  );
  const jobServiceUrl = clean(process.env.JOB_SERVICE_URL ?? process.env.NEXT_PUBLIC_JOB_SERVICE_URL);
  const internalToken = process.env.JOBOCATE_INTERNAL_TOKEN?.trim();
  if (!applicationServiceUrl || !internalToken) return null;
  return { applicationServiceUrl, jobServiceUrl, internalToken };
}

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; message: string | null };

/** POSTs to an internal interview endpoint of application-service. */
export async function postInternal<T>(cfg: InterviewServerConfig, path: string, body: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(`${cfg.applicationServiceUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.internalToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      let message: string | null = null;
      try {
        message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? null;
      } catch {
        // no body
      }
      return { ok: false, status: res.status, message };
    }
    return { ok: true, value: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0, message: null };
  }
}

/** The job's public title, best effort. Null when the job is closed or unreachable. */
export async function jobTitle(cfg: InterviewServerConfig, jobId: string): Promise<string | null> {
  if (!cfg.jobServiceUrl) return null;
  try {
    const res = await fetch(`${cfg.jobServiceUrl}/internal/v1/jobs/${encodeURIComponent(jobId)}/apply-target`, {
      headers: { Authorization: `Bearer ${cfg.internalToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return ((await res.json()) as { title?: string }).title ?? null;
  } catch {
    return null;
  }
}

function clean(v: string | undefined): string | null {
  const t = v?.trim();
  return t ? t.replace(/\/$/, '') : null;
}

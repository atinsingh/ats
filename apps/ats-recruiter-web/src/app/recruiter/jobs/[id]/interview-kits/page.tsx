import Link from 'next/link';
import type { InterviewKit } from '@jobocate/api-sdk';
import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../../../components/RecruiterShell';
import { KitEditor } from '../../../../../components/interviews/KitEditor';
import { readRecruiterConfig } from '../../../../../lib/recruiter-config';
import { interviewFailureMessage } from '../../../../../lib/interviews/platform';

export const dynamic = 'force-dynamic';

/**
 * A job's interview loop (IATS-244): the rounds, what each assesses, and the 1 to 4 rubric that
 * interviewers score against. Kits guide people; they never score or decide anything themselves.
 */
export default async function InterviewKitsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: jobId } = await params;
  const cfg = readRecruiterConfig();
  const title = 'Interview rounds';
  const subtitle = 'What each round assesses, the questions to ask, and what a 1 to 4 looks like.';

  if (!cfg.applicationServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <MissingConfig envName="NEXT_PUBLIC_APPLICATION_SERVICE_URL" />
      </RecruiterShell>
    );
  }

  const base = cfg.applicationServiceUrl.replace(/\/$/, '');
  const headers = { 'X-Jobocate-Tenant-Id': cfg.tenantId, 'X-Jobocate-User-Id': cfg.recruiterUserId };
  async function get<T>(path: string): Promise<{ data: T | null; status: number }> {
    try {
      const res = await fetch(`${base}${path}`, { headers, cache: 'no-store' });
      return { data: res.ok ? ((await res.json()) as T) : null, status: res.status };
    } catch {
      return { data: null, status: 0 };
    }
  }

  const [loop, library] = await Promise.all([
    get<InterviewKit[]>(`/api/v1/interview-kits?jobId=${encodeURIComponent(jobId)}`),
    get<InterviewKit[]>(`/api/v1/interview-kits`),
  ]);

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      <Link href={`/recruiter/jobs/${jobId}`} className="text-sm text-muted-foreground hover:underline">
        Back to the job
      </Link>
      {loop.data ? (
        <KitEditor
          baseUrl={base}
          tenantId={cfg.tenantId}
          userId={cfg.recruiterUserId}
          jobId={jobId}
          initialLoop={loop.data}
          library={library.data ?? []}
        />
      ) : (
        <ErrorBanner message={interviewFailureMessage(loop.status)} />
      )}
    </RecruiterShell>
  );
}

import Link from 'next/link';
import { JobocateHttpError, createJobocateClient, type Job } from '@jobocate/api-sdk';
import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../../../components/RecruiterShell';
import { VaultRanker } from '../../../../../components/vault/VaultRanker';
import { readRecruiterConfig } from '../../../../../lib/recruiter-config';
import { initialSkills } from '../../../../../lib/vault/vault';
import { assignmentNotes, type AssignmentNote } from '../../../../../lib/vault/assignment';
import { localDay } from '../../../../../lib/interviews/interviews';
import { recruiterClient } from '../../../../../lib/submittals/names';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

export const dynamic = 'force-dynamic';

/** Rank the firm's own database for this order, with the reasons behind each match. */
export default async function JobVaultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cfg = await readRecruiterConfig();

  if (!cfg.jobServiceUrl) {
    return (
      <RecruiterShell title="Find in your database">
        <MissingConfig envName="NEXT_PUBLIC_JOB_SERVICE_URL" example="http://localhost:8082" />
      </RecruiterShell>
    );
  }

  const client = createJobocateClient({ baseUrl: cfg.jobServiceUrl, getTenantId: () => cfg.tenantId, getAccessToken: () => cfg.accessToken });
  let job: Job | null = null;
  let error: string | null = null;
  try {
    job = await client.jobs.get(id);
  } catch (e) {
    error = e instanceof JobocateHttpError && e.status === 404 ? 'This job was not found.' : 'The job could not be loaded.';
  }

  if (!job) {
    return (
      <RecruiterShell title="Find in your database">
        <ErrorBanner message={error ?? 'The job could not be loaded.'} />
      </RecruiterShell>
    );
  }

  // IATS-235: who is out on assignment, so a contractor rolling off can be redeployed first.
  let assignments: Record<string, AssignmentNote> = {};
  if (cfg.applicationServiceUrl) {
    try {
      const rows = await recruiterClient(cfg, cfg.applicationServiceUrl).placements.list(500);
      assignments = assignmentNotes(rows, localDay(new Date(), FIRM_TIME_ZONE));
    } catch {
      // Without placements the ranking still works; it just cannot say who is on assignment.
    }
  }

  return (
    <RecruiterShell
      hideNewJob
      title="Find in your database"
      subtitle={`People you already have who fit ${job.title}, with the reasons for each.`}
      actions={
        <Link
          href={`/recruiter/jobs/${job.id}`}
          className="rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
        >
          Back to job
        </Link>
      }
    >
      <VaultRanker
        candidateServiceUrl={cfg.candidateServiceUrl ? cfg.browser.candidate : null}
        tenantId={cfg.tenantId}
        userId={cfg.recruiterUserId}
        initial={initialSkills(job.skills)}
        initialMinYears={job.experienceMinYears ?? null}
        assignments={assignments}
        applicationServiceUrl={cfg.applicationServiceUrl ? cfg.browser.application : null}
        jobId={job.id}
      />
    </RecruiterShell>
  );
}

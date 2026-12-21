import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../components/RecruiterShell';
import { TalentSearchBoard } from '../../../components/talent/TalentSearchBoard';
import { loadPeopleAndJobs } from '../../../lib/candidates/load';
import { pickable } from '../../../lib/jobs/pick';
import { localDay } from '../../../lib/interviews/interviews';
import { readRecruiterConfig, type RecruiterConfig } from '../../../lib/recruiter-config';
import { recruiterClient } from '../../../lib/submittals/names';

export const dynamic = 'force-dynamic';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

/** Candidates on a placement covering today, or null when placements can't be loaded. */
async function onAssignmentIds(cfg: RecruiterConfig, today: string): Promise<string[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  try {
    const rows = await recruiterClient(cfg, cfg.applicationServiceUrl).placements.list(500);
    return rows
      .filter((p) => p.startDate <= today && today <= p.endDate)
      .map((p) => p.candidateProfileId);
  } catch {
    return null;
  }
}

export default async function TalentSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  const { job: jobId } = await searchParams;
  const cfg = await readRecruiterConfig();
  if (!cfg.candidateServiceUrl) {
    return (
      <RecruiterShell title="Talent search">
        <MissingConfig envName="CANDIDATE_SERVICE_URL" example="http://localhost:8083" />
      </RecruiterShell>
    );
  }
  const [loaded, onAssignment, asked] = await Promise.all([
    loadPeopleAndJobs(cfg),
    onAssignmentIds(cfg, localDay(new Date(), FIRM_TIME_ZONE)),
    jobId && cfg.jobServiceUrl
      ? recruiterClient(cfg, cfg.jobServiceUrl)
          .jobs.get(jobId)
          .catch(() => null)
      : null,
  ]);
  if (!loaded) {
    return (
      <RecruiterShell title="Talent search">
        <ErrorBanner message="Your database could not be searched. Reload the page to try again." />
      </RecruiterShell>
    );
  }
  const recent = (loaded.jobs ?? []).map(pickable);
  return (
    <RecruiterShell title="Talent search" width="full">
      <TalentSearchBoard
        people={loaded.people}
        jobs={recent}
        initialJob={asked ? pickable(asked) : (recent[0] ?? null)}
        jobsFailed={loaded.jobs === null}
        onAssignment={onAssignment}
        candidateBase={cfg.browser.candidate}
        applicationBase={cfg.browser.application}
        jobBase={cfg.browser.job}
      />
    </RecruiterShell>
  );
}

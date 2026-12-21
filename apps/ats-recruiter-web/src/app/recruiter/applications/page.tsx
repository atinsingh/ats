import { MissingConfig, RecruiterShell } from '../../../components/RecruiterShell';
import { ReviewWorkspace } from '../../../components/applications/ReviewWorkspace';
import { loadWorkspace } from '../../../lib/applications/load';
import { canMoveApplications, parseState } from '../../../lib/applications/queue';
import { readRecruiterConfig } from '../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

/**
 * Application review (IATS-257): one job's applications as a queue, with the selected person's
 * resume, requirement evidence, questions and notes beside it. URL holds the whole state.
 */
export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const state = parseState(sp);
  const cfg = await readRecruiterConfig();
  if (!cfg.applicationServiceUrl || !cfg.jobServiceUrl || !cfg.candidateServiceUrl) {
    return (
      <RecruiterShell title="Applications">
        <MissingConfig envName="APPLICATION_SERVICE_URL, JOB_SERVICE_URL and CANDIDATE_SERVICE_URL" />
      </RecruiterShell>
    );
  }
  const data = await loadWorkspace(cfg, state.jobId);
  return (
    <ReviewWorkspace
      data={data}
      initial={{ ...state, jobId: data.job?.id ?? state.jobId }}
      me={cfg.recruiterUserId}
      canMove={canMoveApplications(cfg.session?.roles)}
      nowIso={new Date().toISOString()}
      jobBase={cfg.browser.job}
      signOut={Boolean(process.env.RECRUITER_OIDC_ISSUER)}
    />
  );
}

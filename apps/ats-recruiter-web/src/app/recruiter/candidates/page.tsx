import Link from 'next/link';
import { Button } from '@jobocate/ui';

import { CandidateWorkbench } from '../../../components/candidates/CandidateWorkbench';
import {
  EmptyState,
  ErrorBanner,
  MissingConfig,
  RecruiterShell,
} from '../../../components/RecruiterShell';
import { loadPeopleAndJobs } from '../../../lib/candidates/load';
import { pickable } from '../../../lib/jobs/pick';
import { readRecruiterConfig } from '../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

export default async function CandidatesPage() {
  const cfg = await readRecruiterConfig();
  if (!cfg.candidateServiceUrl) {
    return (
      <RecruiterShell title="Candidates">
        <MissingConfig envName="CANDIDATE_SERVICE_URL" example="http://localhost:8083" />
      </RecruiterShell>
    );
  }

  const loaded = await loadPeopleAndJobs(cfg);
  if (!loaded) {
    return (
      <RecruiterShell title="Candidates">
        <ErrorBanner message="Candidates could not be loaded. Reload the page to try again." />
      </RecruiterShell>
    );
  }
  const { people, total, jobs } = loaded;

  return (
    <RecruiterShell
      title="Candidates"
      width="full"
      actions={
        <Button asChild variant="outline">
          <Link href="/recruiter/import">Import resumes</Link>
        </Button>
      }
    >
      {people.length === 0 ? (
        <div className="p-6">
          <EmptyState
            title="No candidates yet"
            hint="Candidates appear here when they apply to a job or you import them."
          />
        </div>
      ) : (
        <CandidateWorkbench
          people={people}
          total={total}
          jobs={(jobs ?? []).map(pickable)}
          candidateBase={cfg.browser.candidate}
          applicationBase={cfg.browser.application}
          jobBase={cfg.browser.job}
        />
      )}
    </RecruiterShell>
  );
}

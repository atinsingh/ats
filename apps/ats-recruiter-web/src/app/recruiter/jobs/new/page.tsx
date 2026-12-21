import { recruiterClient } from '../../../../lib/submittals/names';
import { NewJobForm } from './form';
import { MissingConfig, RecruiterShell } from '../../../../components/RecruiterShell';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

export default async function NewJobPage() {
  const cfg = await readRecruiterConfig();
  // The job can still be written without the client list; its client can be set later.
  const clients = cfg.jobServiceUrl
    ? await recruiterClient(cfg, cfg.jobServiceUrl)
        .clients.list()
        .catch(() => [])
    : [];
  return (
    <RecruiterShell title="New job" subtitle="Save as draft, then publish when ready.">
      {cfg.jobServiceUrl ? (
        <NewJobForm
          apiBase={cfg.browser.job}
          tenantId={cfg.tenantId}
          clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        />
      ) : (
        <MissingConfig envName="NEXT_PUBLIC_JOB_SERVICE_URL" example="http://localhost:8082" />
      )}
    </RecruiterShell>
  );
}

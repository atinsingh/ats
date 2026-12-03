import { RecruiterShell } from '../../../components/RecruiterShell';
import { ImportWizard } from '../../../components/import/ImportWizard';
import { readRecruiterConfig } from '../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const cfg = await readRecruiterConfig();
  return (
    <RecruiterShell
      hideNewJob
      title="Import"
      subtitle="Bring your past candidates and their resumes into your database, from any ATS export or spreadsheet."
    >
      <ImportWizard
        candidateServiceUrl={cfg.candidateServiceUrl ? cfg.browser.candidate : null}
        tenantId={cfg.tenantId}
        userId={cfg.recruiterUserId}
      />
    </RecruiterShell>
  );
}

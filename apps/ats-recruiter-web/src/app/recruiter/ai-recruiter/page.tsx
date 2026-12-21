import { WorkBoard } from '../../../components/ai-recruiter/WorkBoard';
import { ErrorBanner, RecruiterShell } from '../../../components/RecruiterShell';
import { loadWork } from '../../../lib/ai-recruiter/live';
import { localDay } from '../../../lib/interviews/interviews';
import { readRecruiterConfig } from '../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

export default async function AiRecruiterPage() {
  const cfg = await readRecruiterConfig();
  const now = new Date();
  const work = await loadWork(cfg, now, localDay(now, FIRM_TIME_ZONE));
  return (
    <RecruiterShell
      title="AI Recruiter"
      subtitle="It checks the resumes you hold against your open orders and gets the next message ready. It never contacts, adds or turns down anyone: you press send."
    >
      {work ? (
        <WorkBoard
          apiBase={cfg.browser.application}
          tenantId={cfg.tenantId}
          userId={cfg.recruiterUserId}
          orders={work.orders}
          chases={work.chases}
        />
      ) : (
        <ErrorBanner message="Your open orders could not be read just now. Reload to try again." />
      )}
    </RecruiterShell>
  );
}

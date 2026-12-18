import { RecruiterShell } from '../../../components/RecruiterShell';
import { ScreensBoard } from '../../../components/screens/ScreensBoard';
import { representativeJob, representativeScreens } from '../../../lib/screen/representative';

export const dynamic = 'force-dynamic';

export default function ScreensPage() {
  // No voice service or screen store is connected yet (IATS-256 builds the script, consent rules
  // and summary first), so the screens are representative and labelled on the page.
  return (
    <RecruiterShell
      hideNewJob
      title="AI screens"
      subtitle="First-round screens your AI Recruiter runs"
    >
      <ScreensBoard
        job={representativeJob()}
        screens={representativeScreens()}
        firm="Northbridge Staffing"
        recruiter="Riley"
        representative
      />
    </RecruiterShell>
  );
}

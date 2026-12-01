import Link from 'next/link';
import type {
  InterviewFeedback,
  InterviewGuest,
  InterviewKit,
  InterviewPanelStatus,
  InterviewRecord,
} from '@jobocate/api-sdk';
import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../../components/RecruiterShell';
import { InterviewRoom } from '../../../../components/interviews/InterviewRoom';
import { loadColleagueNames } from '../../../../lib/colleagues/names';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { TYPE_TEXT, interviewFailureMessage } from '../../../../lib/interviews/platform';

export const dynamic = 'force-dynamic';

const FIRM_TIME_ZONE = 'America/Toronto';

/**
 * One interview (IATS-244): the signed-in person's scorecard from the round's kit, the panel, and
 * client interviewers. Scores are people's judgements with evidence; nothing here adds them up.
 */
export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cfg = readRecruiterConfig();
  const title = 'Interview';

  if (!cfg.applicationServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title}>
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

  const path = `/api/v1/interviews/${encodeURIComponent(id)}`;
  const [interview, panel, feedback, guests, names] = await Promise.all([
    get<InterviewRecord>(path),
    get<InterviewPanelStatus>(`${path}/panel`),
    get<InterviewFeedback[]>(`${path}/feedback`),
    get<InterviewGuest[]>(`${path}/guests`),
    loadColleagueNames(cfg),
  ]);
  if (!interview.data || !panel.data) {
    return (
      <RecruiterShell hideNewJob title={title}>
        <ErrorBanner message={interviewFailureMessage(interview.data ? panel.status : interview.status)} />
      </RecruiterShell>
    );
  }
  const kit = interview.data.kitId
    ? (await get<InterviewKit>(`/api/v1/interview-kits/${encodeURIComponent(interview.data.kitId)}`)).data
    : null;

  const i = interview.data;
  const when = new Intl.DateTimeFormat('en-CA', {
    timeZone: FIRM_TIME_ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(i.scheduledStart));
  const subtitle = `${kit?.name ?? TYPE_TEXT[i.type]} · ${when}${i.status === 'CANCELLED' ? ' · Cancelled' : ''}`;

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      <div className="flex flex-wrap gap-4 text-sm">
        <Link href="/recruiter/interviews" className="text-muted-foreground hover:underline">
          All interviews
        </Link>
        <Link
          href={`/recruiter/interviews/debrief?application=${encodeURIComponent(i.applicationId)}`}
          className="text-muted-foreground hover:underline"
        >
          Debrief for this candidate
        </Link>
        {i.meetingUrl ? (
          <a href={i.meetingUrl} className="text-muted-foreground hover:underline" rel="noreferrer" target="_blank">
            Join link
          </a>
        ) : null}
      </div>
      <InterviewRoom
        baseUrl={base}
        tenantId={cfg.tenantId}
        userId={cfg.recruiterUserId}
        interviewId={i.id}
        started={Date.parse(i.scheduledStart) <= Date.now()}
        cancelled={i.status === 'CANCELLED'}
        kit={kit}
        initialPanel={panel.data}
        initialFeedback={feedback.data ?? []}
        initialGuests={guests.data ?? []}
        colleagues={[...names].map(([cid, name]) => ({ id: cid, name }))}
        portalUrl={cfg.jobPortalUrl}
      />
    </RecruiterShell>
  );
}

import Link from 'next/link';
import type { InterviewDebriefRound } from '@jobocate/api-sdk';
import {
  EmptyState,
  ErrorBanner,
  MissingConfig,
  RecruiterShell,
} from '../../../../components/RecruiterShell';
import { loadColleagueNames } from '../../../../lib/colleagues/names';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import {
  debriefRows,
  interviewFailureMessage,
  scoreText,
} from '../../../../lib/interviews/platform';
import { Card } from '@jobocate/ui';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIRM_TIME_ZONE = 'America/Toronto';

/**
 * Every interview round of one candidate side by side, per focus area (IATS-244). There is no
 * total, average or ranking on purpose: the people in the debrief weigh the evidence and decide.
 */
export default async function DebriefPage({
  searchParams,
}: {
  searchParams: Promise<{ application?: string; candidate?: string }>;
}) {
  const sp = await searchParams;
  const cfg = await readRecruiterConfig();
  const title = 'Interview debrief';
  const subtitle =
    'Each interviewer’s score and evidence by focus area. No totals: the team decides.';

  if (!cfg.applicationServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <MissingConfig envName="NEXT_PUBLIC_APPLICATION_SERVICE_URL" />
      </RecruiterShell>
    );
  }
  const application = sp.application && UUID.test(sp.application) ? sp.application : null;
  if (!application) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <EmptyState
          title="Open a debrief from a candidate"
          hint="Use “Interview debrief” on the candidate’s page."
        />
      </RecruiterShell>
    );
  }

  const base = cfg.applicationServiceUrl.replace(/\/$/, '');
  let rounds: InterviewDebriefRound[] | null = null;
  let status = 0;
  try {
    const res = await fetch(`${base}/api/v1/interviews/debrief?applicationId=${application}`, {
      headers: cfg.headers,
      cache: 'no-store',
    });
    status = res.status;
    if (res.ok) rounds = (await res.json()) as InterviewDebriefRound[];
  } catch {
    status = 0;
  }
  if (!rounds) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
        <ErrorBanner message={interviewFailureMessage(status)} />
      </RecruiterShell>
    );
  }
  const names = await loadColleagueNames(cfg);
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: FIRM_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle}>
      {sp.candidate && UUID.test(sp.candidate) ? (
        <Link
          href={`/recruiter/candidates/${sp.candidate}`}
          className="text-sm text-muted-foreground hover:underline"
        >
          Back to the candidate
        </Link>
      ) : null}
      {rounds.length === 0 ? (
        <EmptyState
          title="No interviews yet"
          hint="Rounds appear here once interviews are scheduled."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {rounds.map((r) => {
            const waiting = [
              ...r.interviewers
                .filter((i) => !i.submitted)
                .map((i) => names.get(i.userId) ?? 'Teammate'),
              ...r.guests.filter((g) => !g.submitted).map((g) => g.name),
            ];
            return (
              <Card asChild key={r.interviewId}>
                <section className="flex flex-col gap-4 p-5 sm:p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-lg">
                      <Link
                        href={`/recruiter/interviews/${r.interviewId}`}
                        className="hover:underline"
                      >
                        {r.kitName ?? 'Interview'}
                      </Link>
                    </h2>
                    <span className="text-sm text-muted-foreground">
                      {day.format(new Date(r.scheduledStart))}
                      {r.status === 'CANCELLED' ? ' · Cancelled' : ''}
                    </span>
                  </div>
                  {r.hiddenUntilYouSubmit ? (
                    <p className="text-sm text-muted-foreground">
                      You are on this panel. Submit your scorecard to see your colleagues’ scores.
                    </p>
                  ) : r.areas.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No scorecards yet.</p>
                  ) : (
                    <dl className="flex flex-col gap-4">
                      {debriefRows(r, names).map((row) => (
                        <div key={row.key} className="flex flex-col gap-2">
                          <dt className="text-sm font-medium">{row.name}</dt>
                          <dd>
                            <ul className="grid gap-2 sm:grid-cols-2">
                              {row.cells.map((c, n) => (
                                <li
                                  key={`${row.key}-${n}`}
                                  className="flex flex-col gap-1 rounded-lg bg-muted p-3 text-sm"
                                >
                                  <span className="font-medium">
                                    {c.who}: {scoreText(c.score)}
                                  </span>
                                  {c.note ? (
                                    <span className="text-muted-foreground">{c.note}</span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {waiting.length ? (
                    <p className="text-sm text-muted-foreground">
                      Still to submit: {waiting.join(', ')}
                    </p>
                  ) : null}
                </section>
              </Card>
            );
          })}
        </div>
      )}
    </RecruiterShell>
  );
}

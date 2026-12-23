import { cookies } from 'next/headers';
import Link from 'next/link';
import { Card, cn, RisingWords } from '@jobocate/ui';

import { Floor } from '../../../components/home/Floor';
import { ENTRANCE_COOKIE } from '../../../lib/home/entrance';
import { SeenToday } from '../../../components/home/SeenToday';
import { HandOver } from '../../../components/steps/HandOver';
import { StepList } from '../../../components/steps/StepList';
import { RecruiterShell } from '../../../components/RecruiterShell';
import { disconnected, formatCost, formatRunTime } from '../../../lib/agents/agents';
import {
  representativeAgents,
  representativeConnections,
  representativeRuns,
} from '../../../lib/agents/representative';
import {
  attentionList,
  clock,
  decisionSummary,
  homeHeadline,
  greeting,
  interviewsToday,
  longDate,
  sampleNote,
  type Attention,
  type Tone,
} from '../../../lib/home/home';
import { businessDays, localDay, zonedToIso } from '../../../lib/interviews/interviews';
import { representativeInterviews } from '../../../lib/interviews/representative';
import { placementFlags, placementTotals } from '../../../lib/placements/placements';
import { representativePlacements } from '../../../lib/placements/representative';
import {
  loadAgenda,
  loadFloor,
  loadLiveProposals,
  loadPlacements,
  loadSubmittals,
} from '../../../lib/live/loaders';
import {
  promiseState,
  representativeOrders,
  scorecard,
  shortlistDueBy,
  timeLeft,
} from '../../../lib/promise/promise';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import { isBlocked } from '../../../lib/review/queue';
import { loadHandover, loadMySteps } from '../../../lib/steps/live';
import { representativeProposals } from '../../../lib/review/representative';
import {
  candidateHref,
  followUpDue,
  followUpText,
  repliesWaiting,
  replyStep,
  REPLY_VERB,
  submittalStats,
} from '../../../lib/submittals/submittals';
import { representativeSubmittals } from '../../../lib/submittals/representative';
import { loadErasureCount } from '../../../lib/mail/erasure-live';
import { erasureLine } from '../../../lib/mail/erasure-review';
import { loadWaiting } from '../../../lib/mail/waiting-live';
import {
  canChase,
  failedSendsLine,
  waitingCount,
  waitingLine,
  withWaiting,
} from '../../../lib/submittals/chase';

export const dynamic = 'force-dynamic';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

const TONE_WORD: Record<Tone, string> = { danger: 'Urgent', warning: 'Soon', info: 'FYI' };
const TONE_TEXT: Record<Tone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  info: 'text-info',
};

const TONE: Record<Tone, string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  info: 'bg-info',
};

const STAGE_BUTTON =
  'inline-flex min-h-target items-center rounded-full px-5 text-sm transition-colors';

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One figure in the quiet strip under the stage. */
function Fact({
  label,
  value,
  note,
  href,
}: {
  label: string;
  value: number;
  note: string;
  href: string;
}) {
  return (
    <li className="min-w-0 flex-1">
      <Link
        href={href}
        prefetch={false}
        className="flex min-h-target items-baseline gap-3 rounded-lg px-4 py-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            'text-title tabular-nums',
            value === 0 && 'font-normal text-muted-foreground',
          )}
        >
          {value}
        </span>
        <span className="min-w-0">
          <span className="block text-subheading">{label}</span>
          <span className="block text-caption text-muted-foreground">{note}</span>
        </span>
      </Link>
    </li>
  );
}

export default async function CommandCenterPage() {
  // Summarises the same data each module shows: real wherever its service answers, labelled
  // samples otherwise. Agent runs and connections have no service yet, so they stay samples.
  // It only links to the modules; every decision is still made in the Review queue.
  const cfg = await readRecruiterConfig();
  const now = new Date();
  const today = localDay(now, FIRM_TIME_ZONE);
  const [
    liveProposals,
    liveAgenda,
    liveSubmittals,
    livePlacements,
    floor,
    steps,
    handover,
    liveWaiting,
    erasureCount,
  ] = await Promise.all([
    loadLiveProposals(cfg),
    loadAgenda(cfg),
    loadSubmittals(cfg),
    loadPlacements(cfg),
    loadFloor(cfg, now),
    loadMySteps(cfg, today),
    loadHandover(cfg, false),
    loadWaiting(cfg),
    loadErasureCount(cfg),
  ]);
  const days = businessDays(now, FIRM_TIME_ZONE, 5);
  const toIso = (day: string, time: string) => zonedToIso(day, time, FIRM_TIME_ZONE);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const at = (daysAgo: number, time: string) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - daysAgo);
    const iso = toIso(d.toISOString().slice(0, 10), time);
    return iso > now.toISOString() ? now.toISOString() : iso;
  };

  const proposals = liveProposals ?? representativeProposals(now);
  const decisions = decisionSummary(proposals, now);
  const interviews = interviewsToday(
    liveAgenda ?? representativeInterviews(days, toIso, now),
    now,
    FIRM_TIME_ZONE,
  );
  // IATS-273: the mail service's own list of held submittals too, so nothing it holds is chased.
  const submittals = liveSubmittals
    ? withWaiting(liveSubmittals, liveWaiting)
    : representativeSubmittals(now);
  // Live only: samples have no mail replies, so the count is unknown rather than zero.
  const mailReplies = waitingCount(liveWaiting).count;
  const subStats = submittalStats(submittals, now);
  const placements = livePlacements ?? representativePlacements(today);
  const placeTotals = placementTotals(placements, today);
  const overnight = representativeRuns(at)
    .filter((r) => now.getTime() - Date.parse(r.at) <= 24 * 3_600_000)
    .sort((a, b) => b.at.localeCompare(a.at));

  // The "Shortlist for every order" promise. Orders are samples until a job-order service records
  // when each order's first shortlist went out.
  const orders = representativeOrders(now, FIRM_TIME_ZONE);
  const promise = scorecard(orders, FIRM_TIME_ZONE, now);
  const openOrders = orders
    .map((o) => ({
      ...o,
      state: promiseState(o, FIRM_TIME_ZONE, now),
      dueAt: shortlistDueBy(o.openedAt, FIRM_TIME_ZONE),
    }))
    .filter((o) => o.state !== 'met')
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const agentName = new Map(representativeAgents().map((a) => [a.id, a.name]));

  // IATS-246: connections have no service yet, so their alerts are samples. Once any module is
  // live, a made-up "disconnected" alarm would read as real, so samples only show in demo mode.
  const allSample = !liveProposals && !liveAgenda && !liveSubmittals && !livePlacements;
  const line = waitingLine(mailReplies);
  // Live only and administrators only: null on 403, 404 or errors shows nothing.
  const erasure = erasureLine(erasureCount);
  const failedSends = failedSendsLine(liveWaiting);
  const mailAttention: Attention[] = [
    ...(failedSends
      ? [{ id: 'mail-failed', tone: 'danger' as const, ...failedSends, sample: false }]
      : []),
    ...(line ? [{ id: 'mail-replies', tone: 'warning' as const, ...line, sample: false }] : []),
    ...(erasure
      ? [{ id: 'erasure-review', tone: 'warning' as const, ...erasure, sample: false }]
      : []),
  ];
  const replies = repliesWaiting(submittals).map(
    (s): Attention => ({
      id: `reply-${s.id}`,
      tone: s.status === 'client-passed' ? 'info' : 'warning',
      title: `${s.client} ${REPLY_VERB[s.status]} ${s.candidate}`,
      detail: [
        s.latest,
        s.status === 'interview' && s.clientAvailability
          ? `Times they offered: ${s.clientAvailability}`
          : '',
        replyStep(s)!.text,
      ]
        .filter(Boolean)
        .join('. ')
        .replace(/([?.!])\. /g, '$1 '),
      href: candidateHref(s) ?? '/recruiter/submittals',
      sample: liveSubmittals === null,
    }),
  );
  const others = attentionList(
    (allSample ? openOrders : [])
      .filter((o) => o.state === 'missed' || o.state === 'at-risk')
      .map(
        (o): Attention => ({
          id: `promise-${o.id}`,
          tone: 'danger',
          title: `Shortlist ${o.state === 'missed' ? 'missed' : 'due soon'}: ${o.title} for ${o.client}`,
          detail: `${timeLeft(o.dueAt, now)} on the one-business-day promise. Due ${clock(o.dueAt, FIRM_TIME_ZONE)}.`,
          href: o.href,
          at: o.dueAt,
          sample: true,
        }),
      ),
    (allSample ? disconnected(representativeConnections(ago)) : []).map(
      (c): Attention => ({
        id: `conn-${c.id}`,
        tone: 'danger',
        title: `${c.name} is disconnected`,
        detail: c.held ?? c.use,
        href: `/recruiter/settings#conn-${c.id}`,
        at: c.since,
        // Connections have no live service yet (see the Settings banner).
        sample: true,
      }),
    ),
    proposals.filter(isBlocked).map(
      (p): Attention => ({
        id: `blocked-${p.id}`,
        tone: 'danger',
        title: p.title,
        detail: `Blocked by a failed check. ${p.dueLabel}.`,
        href: '/recruiter/review',
        at: p.dueAt,
        sample: liveProposals === null,
      }),
    ),
    submittals
      .filter((s) => canChase(s) && followUpDue(s, now))
      .map(
        (s): Attention => ({
          id: `follow-${s.id}`,
          tone: 'warning',
          title: `Follow up with ${s.client}`,
          detail: `${s.candidate} for ${s.job}: ${followUpText(s)}`,
          href: '/recruiter/submittals',
          sample: liveSubmittals === null,
        }),
      ),
    placements.flatMap((p) =>
      placementFlags(p, today)
        .filter((f) => f.tone === 'warning')
        .map(
          (f): Attention => ({
            id: `place-${p.id}-${f.label}`,
            tone: 'warning',
            title: `${p.contractor} at ${p.client}`,
            detail: f.label,
            href: '/recruiter/placements',
            sample: livePlacements === null,
          }),
        ),
    ),
  );

  const attention = [...mailAttention, ...replies, ...others];

  // A client who has answered comes before your own approvals.
  const next = replies.length ? null : decisions.next;
  const hello = `${greeting(now, FIRM_TIME_ZONE)}.`;
  // The page makes its entrance once a day; after that it opens still.
  const entrance = !(await cookies()).has(ENTRANCE_COOKIE);
  /** A client reply, or an empty queue with something else waiting, becomes the main action. */
  const leadWithAttention = replies.length > 0 || (decisions.total === 0 && attention.length > 0);
  const note = sampleNote([
    { label: 'the Review queue', live: liveProposals !== null },
    { label: 'interviews', live: liveAgenda !== null },
    { label: 'submittals', live: liveSubmittals !== null },
    { label: 'placements', live: livePlacements !== null },
    { label: 'agent activity', live: false },
    { label: 'order promise', live: false },
  ]);

  return (
    <RecruiterShell title="Command center" subtitle={longDate(now, FIRM_TIME_ZONE)} hero>
      <div className="flex flex-col gap-10">
        <SeenToday />
        {allSample && note ? (
          <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
            {note}
          </p>
        ) : null}

        <>
          <section
            aria-labelledby="decisions-title"
            className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-center"
          >
            <div className="flex flex-col gap-4">
              <h2 id="decisions-title" className="text-balance text-display">
                <span className="stage-muted">
                  <RisingWords text={hello} play={entrance} />
                </span>
                <br />
                <RisingWords
                  text={homeHeadline(decisions.total, attention.length, replies.length)}
                  play={entrance}
                  from={hello.split(' ').length}
                />
              </h2>
              {decisions.urgent || decisions.blocked ? (
                <p className="text-sm stage-muted">
                  {[
                    decisions.urgent ? `${decisions.urgent} due within 3 hours` : '',
                    decisions.blocked ? `${decisions.blocked} blocked by a check` : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {leadWithAttention ? (
                  <Link
                    href={attention[0]!.href}
                    prefetch={false}
                    className={cn(STAGE_BUTTON, 'stage-button')}
                  >
                    {replies.length
                      ? 'Open the reply'
                      : attention.length === 1
                        ? 'Open it'
                        : 'Open the most urgent'}
                    <span className="sr-only">: {attention[0]!.title}</span>
                  </Link>
                ) : null}
                <Link
                  href="/recruiter/review"
                  prefetch={false}
                  className={cn(
                    STAGE_BUTTON,
                    leadWithAttention ? 'stage-button-quiet' : 'stage-button',
                  )}
                >
                  Start review
                </Link>
              </div>
            </div>
            {next ? (
              <div className="accent-card flex flex-col gap-2 rounded-xl p-6">
                <p className="text-caption">Up next, {lowerFirst(next.dueLabel)}</p>
                <p className="text-heading">{next.title}</p>
                <p className="text-sm">{next.summary}</p>
                <p className="text-caption">
                  {next.destination.startsWith('nowhere')
                    ? 'Approving records your decision. Nothing is sent from here.'
                    : `${next.agent ? `Drafted by the ${next.agent} agent.` : 'Prepared by your team.'} Goes ${next.destination} once you approve.`}
                </p>
              </div>
            ) : attention[0] ? (
              <div className="accent-card flex flex-col gap-2 rounded-xl p-6">
                <p className="text-caption">
                  {replies.length ? 'Client reply' : 'Most urgent'}
                  {attention[0].sample ? ' (sample)' : ''}
                </p>
                <p className="text-heading">{attention[0].title}</p>
                <p className="text-sm">{attention[0].detail}</p>
              </div>
            ) : null}
          </section>
          {steps === 'hidden' ? null : (
            <Card asChild>
              <section aria-labelledby="steps-title" className="flex flex-col gap-3 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="steps-title" className="text-section-title">
                    Your next steps
                  </h2>
                  {handover ? (
                    <HandOver
                      apiBase={cfg.browser.application}
                      tenantId={cfg.tenantId}
                      me={cfg.recruiterUserId}
                      from={handover.from}
                      to={handover.to}
                    />
                  ) : null}
                </div>
                {steps === 'failed' ? (
                  <p className="text-sm text-warning">
                    Your next steps could not be read just now, so something may be due. Reload to
                    try again.
                  </p>
                ) : (
                  <>
                    <StepList
                      apiBase={cfg.browser.application}
                      tenantId={cfg.tenantId}
                      steps={steps.due}
                      today={today}
                      linked
                    />
                    <p className="text-sm text-muted-foreground">
                      {steps.due.length ? '' : 'Nothing due today. '}
                      {steps.later
                        ? `${steps.later} more after today.`
                        : steps.due.length
                          ? ''
                          : 'Set a next step on any candidate or client and it shows here on the day.'}
                    </p>
                  </>
                )}
              </section>
            </Card>
          )}
          {floor?.length ? (
            <div className="stage stage-float rounded-xl p-5 sm:p-8">
              <Floor rows={floor} entrance={entrance} />
            </div>
          ) : null}
        </>

        <ul className="flex flex-col gap-1 sm:flex-row">
          <Fact
            label="Interviews today"
            value={interviews.list.length}
            note={
              interviews.next
                ? `Next at ${clock(interviews.next.startsAt, FIRM_TIME_ZONE)}`
                : 'None left today'
            }
            href="/recruiter/interviews"
          />
          <Fact
            label="Submittals this week"
            value={subStats.submittedThisWeek}
            note={`${subStats.waitingOnClients} waiting on clients`}
            href="/recruiter/submittals"
          />
          <Fact
            label="Contractors on assignment"
            value={placeTotals.onAssignment}
            note={`${placeTotals.endingSoon} ending within 30 days`}
            href="/recruiter/placements"
          />
        </ul>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card asChild>
            <section
              aria-labelledby="attention-title"
              className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
            >
              <h2 id="attention-title" className="text-section-title">
                Needs your attention
              </h2>
              {attention.length ? (
                <ul className="divide-y divide-border">
                  {attention.map((a) => (
                    <li key={a.id}>
                      <Link
                        href={a.href}
                        prefetch={false}
                        className="flex items-start gap-3 rounded-md py-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          aria-hidden="true"
                          className={cn('mt-1.5 size-2 shrink-0 rounded-full', TONE[a.tone])}
                        />
                        <span className="min-w-0">
                          <span className="block font-medium">
                            {/* Words, not only the dot colour, carry the urgency (WCAG 1.4.1). */}
                            <span
                              className={cn('mr-1.5 text-caption font-semibold', TONE_TEXT[a.tone])}
                            >
                              {TONE_WORD[a.tone]}
                            </span>
                            {a.title}
                            {a.sample ? (
                              <span className="ml-2 rounded bg-info-soft px-1.5 py-0.5 text-caption font-medium text-info">
                                Sample
                              </span>
                            ) : null}
                          </span>
                          <span className="block text-caption text-muted-foreground">
                            {a.detail}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nothing needs you outside the queue.
                </p>
              )}
            </section>
          </Card>

          <div className="flex min-w-0 flex-col gap-5">
            <Card asChild>
              <section aria-labelledby="schedule-title" className="flex flex-col gap-3 p-5 sm:p-6">
                <h2 id="schedule-title" className="text-section-title">
                  Today&apos;s interviews
                </h2>
                {interviews.list.length ? (
                  <ol className="flex flex-col gap-2">
                    {interviews.list.map((i) => (
                      <li key={i.id} className="flex gap-3 text-sm">
                        <span className="w-16 shrink-0 tabular-nums text-muted-foreground">
                          {clock(i.startsAt, FIRM_TIME_ZONE)}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium">{i.title}</span>
                          <span className="block text-caption text-muted-foreground">
                            {i.detail} · {i.medium}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">No interviews today.</p>
                )}
              </section>
            </Card>
          </div>
        </div>

        {/* Made-up figures stay out of the way of real ones: closed unless everything is a sample. */}
        <details open={allSample} className="group">
          <summary className="flex min-h-target cursor-pointer items-center rounded-md text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
              className="mr-2 size-4 transition-transform group-open:rotate-90"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="m6 3 5 5-5 5" />
            </svg>
            Preview with sample data: shortlist promise and agent activity
          </summary>
          <div className="mt-3 grid gap-5 xl:grid-cols-2">
            <Card asChild>
              <section aria-labelledby="promise-title" className="flex flex-col gap-3 p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="promise-title" className="text-section-title">
                    Shortlist promise this month
                    <span className="ml-2 rounded bg-info-soft px-1.5 py-0.5 align-middle text-caption font-medium text-info">
                      Sample
                    </span>
                  </h2>
                  <p className="text-caption text-muted-foreground">
                    A ranked shortlist from your own vault within one business day of every new
                    order.
                  </p>
                </div>
                <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                  <li>
                    <span className="font-semibold text-foreground tabular-nums">
                      {promise.orders}
                    </span>{' '}
                    new orders
                  </li>
                  <li>
                    <span className="font-semibold text-foreground tabular-nums">
                      {promise.met}
                    </span>{' '}
                    shortlisted in time
                  </li>
                  <li>
                    <span className="font-semibold text-foreground tabular-nums">
                      {promise.open}
                    </span>{' '}
                    on the clock
                  </li>
                  <li>
                    <span
                      className={cn(
                        'font-semibold tabular-nums',
                        promise.missed ? 'text-danger' : 'text-foreground',
                      )}
                    >
                      {promise.missed}
                    </span>{' '}
                    missed
                  </li>
                </ul>
                {promise.nextMonthFree ? (
                  <p role="status" className="text-sm font-medium text-danger">
                    An order missed the promise, so next month is free for your firm.
                  </p>
                ) : null}
                {openOrders.length ? (
                  <ul className="divide-y divide-border">
                    {openOrders.map((o) => (
                      <li key={o.id}>
                        <Link
                          href={o.href}
                          prefetch={false}
                          className="flex flex-wrap items-baseline justify-between gap-2 rounded-md py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="min-w-0 text-sm">
                            <span className="font-medium">{o.title}</span>
                            <span className="text-muted-foreground"> · {o.client}</span>
                          </span>
                          <span
                            className={cn(
                              'text-caption font-semibold tabular-nums',
                              o.state === 'on-track' ? 'text-muted-foreground' : 'text-danger',
                            )}
                          >
                            {o.state === 'missed'
                              ? 'Missed · '
                              : o.state === 'at-risk'
                                ? 'At risk · '
                                : ''}
                            {timeLeft(o.dueAt, now)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Every new order has its shortlist.
                  </p>
                )}
              </section>
            </Card>

            <Card asChild>
              <section aria-labelledby="overnight-title" className="flex flex-col gap-3 p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="overnight-title" className="text-section-title">
                    Agents in the last 24 hours
                  </h2>
                  <Link
                    href="/recruiter/agents"
                    prefetch={false}
                    className="text-sm font-semibold underline-offset-4 hover:underline"
                  >
                    All agents
                  </Link>
                </div>
                {overnight.length ? (
                  <ul className="flex flex-col gap-2">
                    {overnight.map((r) => (
                      <li key={r.id} className="text-sm">
                        <span className="block">
                          <span className="font-medium">
                            {agentName.get(r.agentId) ?? 'Agent'}:{' '}
                          </span>
                          <span className={cn(r.failed && 'font-semibold text-danger')}>
                            {r.output}
                          </span>
                        </span>
                        <span className="block text-caption text-muted-foreground">
                          {formatRunTime(r.at, now, FIRM_TIME_ZONE)} · {r.result} ·{' '}
                          {formatCost(r.costCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No agent runs in the last day.</p>
                )}
              </section>
            </Card>
          </div>
        </details>
      </div>
    </RecruiterShell>
  );
}

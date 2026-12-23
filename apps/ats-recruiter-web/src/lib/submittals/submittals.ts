/**
 * Submittals list logic. Pure, so the rules are unit-tested (test/submittals.test.ts) and the page
 * stays thin. A flag here only suggests a follow-up; nothing is sent from this screen.
 */

import { safeZone } from '../dates/zone.ts';
import { canChase } from './chase.ts';

export type SubmittalStatus =
  | 'awaiting-approval'
  | 'blocked'
  | 'client-reviewing'
  | 'interview'
  | 'offer'
  | 'client-passed'
  | 'withdrawn';

export const STATUS_LABEL: Record<SubmittalStatus, string> = {
  'awaiting-approval': 'Waiting for you',
  blocked: 'Blocked',
  'client-reviewing': 'Client reviewing',
  interview: 'Interview',
  offer: 'Offer',
  'client-passed': 'Client passed',
  withdrawn: 'Withdrawn',
};

export type PassReason = 'SKILLS' | 'PAY' | 'LOCATION' | 'TIMING' | 'FIT' | 'NOT_SAID';

export const PASS_REASONS: readonly [PassReason, string][] = [
  ['SKILLS', 'Skills or experience'],
  ['PAY', 'Pay or rate'],
  ['LOCATION', 'Location'],
  ['TIMING', 'Timing'],
  ['FIT', 'Fit'],
  ['NOT_SAID', "They didn't say"],
];

/** What still has to be filled in before a reason can be saved, or null when it is ready. */
export function passReasonProblem(reason: PassReason | '', note: string): string | null {
  if (!reason) return "Choose why they passed. If you don't know, choose “They didn't say”.";
  if (reason === 'FIT' && !note.trim()) return 'Write what did not fit, in their words.';
  return null;
}

export interface Submittal {
  id: string;
  jobId?: string;
  /** Set only when the client passed. Missing on passes from before reasons were asked for. */
  passReason?: PassReason;
  candidate: string;
  job: string;
  client: string;
  /** How it reaches the client, e.g. "Beeline", "Fieldglass" or "direct". */
  channel: string;
  status: SubmittalStatus;
  /** Bill rate in dollars per hour, if set. */
  billRate?: number;
  /** When the candidate was shortlisted for this job. */
  shortlistedAt?: string;
  /** When it went to the client. Missing while it waits for approval or is blocked. */
  submittedAt?: string;
  /** The client's latest reply or portal update, if any. */
  lastClientActivityAt?: string;
  /** Short note on the latest event, e.g. "Interview Nov 27" or "Wants retail domain". */
  latest: string;
  owner: string;
  /** Ids for links. Missing on sample rows. */
  candidateId?: string;
  applicationId?: string;
  /** Where the person stands on the job, loaded only once the client has answered. */
  stage?: string;
  /** Start of their next booked interview on this job, if any. */
  bookedAt?: string;
  /** IATS-271: the times the client offered when they asked to interview on their shortlist link. */
  clientAvailability?: string;
  /** IATS-271: the reply-by date on an open shortlist link that still waits on this person. */
  replyBy?: string;
  /** The zone that date was chosen in, to read it as the client does. */
  replyByZone?: string;
  /**
   * IATS-273: a reply or logged call newer than the last thing sent is still unresolved, or a
   * decision was recorded since. No chase or pause is suggested while this is set.
   */
  replyWaiting?: boolean;
  /** IATS-273: delivery of the latest email sent from Insyght, if any. */
  mailDelivery?: 'SENDING' | 'SENT' | 'FAILED' | 'BOUNCED';
  /** The latest email failed or bounced: never treated as sent, never chased. */
  sendFailed?: boolean;
  /** Why it cannot go out. Set when status is "blocked". */
  block?: { kind: 'duplicate' | 'margin'; detail: string };
}

/** No recorded decision for more than this many business days gets a follow-up flag. */
export const FOLLOW_UP_BUSINESS_DAYS = 3;

/** Statuses a person still has to act on before anything goes to the client. */
export const NEEDS_YOU: readonly SubmittalStatus[] = ['awaiting-approval', 'blocked'];

/**
 * Weekdays after `from`, up to and including `to`, counted on UTC calendar days. Public holidays
 * are not known here yet, so they count as business days.
 */
export function businessDaysBetween(from: Date, to: Date): number {
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const end = day(to);
  let n = 0;
  for (let t = day(from) + 86_400_000; t <= end; t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

/** Business days since the client last did anything, or null when it is not with the client. */
export function clientSilence(s: Submittal, now: Date): number | null {
  if (s.status !== 'client-reviewing') return null;
  const since = s.lastClientActivityAt ?? s.submittedAt;
  if (!since) return null;
  return businessDaysBetween(new Date(since), now);
}

/**
 * A client on a shortlist link was given a reply-by date, so they are chased after it passes.
 * Anyone else is chased after more than 3 business days of silence.
 */
export function followUpDue(s: Submittal, now: Date): boolean {
  // An outside reply or a recorded decision is waiting: chasing now would chase an answer.
  if (!canChase(s)) return false;
  if (s.replyBy) return s.status === 'client-reviewing' && now.getTime() > Date.parse(s.replyBy);
  const days = clientSilence(s, now);
  return days !== null && days > FOLLOW_UP_BUSINESS_DAYS;
}

/** Why the follow-up is due, for the line under it. */
export function followUpText(s: Submittal): string {
  if (!s.replyBy) return 'no recorded decision in over 3 business days';
  const day = new Date(s.replyBy).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: safeZone(s.replyByZone),
  });
  return `no answer by ${day}, the date they were given`;
}

/** This many unclear passes in a row and another person is a guess. A starting point, not a rule. */
export const UNCLEAR_PASSES = 3;

/**
 * The newest passes in a row on one order that came without a reason, or none when there are too
 * few to matter. A clear reason, an interview or an offer ends the run. Passes from before reasons
 * were asked for say nothing either way, so they are left out.
 */
export function unclearPasses(rows: readonly Submittal[], jobId: string): Submittal[] {
  const answers = rows
    .filter(
      (s) =>
        s.jobId === jobId &&
        (s.status === 'interview' ||
          s.status === 'offer' ||
          (s.status === 'client-passed' && s.passReason)),
    )
    .sort((a, b) => (b.lastClientActivityAt ?? '').localeCompare(a.lastClientActivityAt ?? ''));
  const end = answers.findIndex((s) => s.passReason !== 'NOT_SAID');
  const run = end < 0 ? answers : answers.slice(0, end);
  return run.length >= UNCLEAR_PASSES ? run : [];
}

/** How the service starts the note when a client asks for more info on their shortlist link. */
const ASKED = 'Needs more info';

export const askedQuestion = (s: Submittal) =>
  s.status === 'client-reviewing' && s.latest.startsWith(ASKED);

/**
 * The AI Recruiter's chase list: with the client, follow-up due, no open question, and nothing
 * holding the chase (see canChase).
 */
export function chasesDue(rows: readonly Submittal[], now: Date): Submittal[] {
  return rows.filter(
    (s) =>
      s.status === 'client-reviewing' && canChase(s) && !askedQuestion(s) && followUpDue(s, now),
  );
}

const BEFORE_INTERVIEW = ['APPLIED', 'SCREENING', 'SHORTLISTED'];

/**
 * What the client's answer asks of you, or null once the person's stage reflects it. Only suggests:
 * a person makes the move. `to` is the stage that settles it.
 */
export function replyStep(s: Submittal): { to?: string; text: string } | null {
  if (askedQuestion(s)) return { text: 'Answer the question; they decide after that.' };
  if (!s.stage) return null;
  // The stage could not be read: better to show an answered reply than to hide a waiting one.
  const unknown = s.stage === 'UNKNOWN';
  if (s.status === 'interview' && (unknown || BEFORE_INTERVIEW.includes(s.stage))) {
    return {
      to: 'INTERVIEW_SCHEDULED',
      text: s.bookedAt
        ? 'The interview is booked. Move them to interview scheduled.'
        : 'Offer interview times, then move them to interview scheduled.',
    };
  }
  if (
    s.status === 'offer' &&
    (unknown || [...BEFORE_INTERVIEW, 'INTERVIEW_SCHEDULED', 'INTERVIEWED'].includes(s.stage))
  ) {
    return { to: 'OFFERED', text: 'Agree the terms, then move them to offered.' };
  }
  if (
    s.status === 'client-passed' &&
    (unknown ||
      [...BEFORE_INTERVIEW, 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED'].includes(s.stage))
  ) {
    return { to: 'REJECTED', text: 'Close them out on this job, or put them forward elsewhere.' };
  }
  return null;
}

/** "wants to interview", for "Lakeshore wants to interview Alex". */
export const REPLY_VERB: Partial<Record<SubmittalStatus, string>> = {
  'client-reviewing': 'has a question about',
  interview: 'wants to interview',
  offer: 'wants to make an offer to',
  'client-passed': 'passed on',
};

/** Answers still to act on: someone the client wants first, then newest first. A pass does not count while another client still has them. */
export function repliesWaiting(rows: readonly Submittal[]): Submittal[] {
  const open = new Set(
    rows
      .filter((s) => ['client-reviewing', 'interview', 'offer'].includes(s.status))
      .map((s) => s.applicationId),
  );
  return rows
    .filter((s) => replyStep(s) && !(s.status === 'client-passed' && open.has(s.applicationId)))
    .sort(
      (a, b) =>
        Number(a.status === 'client-passed') - Number(b.status === 'client-passed') ||
        (b.lastClientActivityAt ?? '').localeCompare(a.lastClientActivityAt ?? ''),
    );
}

/** The candidate on this job, or undefined for a sample row. */
export const candidateHref = (s: Submittal) =>
  s.candidateId && s.applicationId
    ? `/recruiter/candidates/${s.candidateId}?app=${s.applicationId}`
    : undefined;

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface SubmittalFilter {
  query?: string;
  status?: SubmittalStatus | 'all';
  client?: string;
}

/** Every word of the query must match the candidate, job or client. */
export function filterSubmittals(rows: readonly Submittal[], f: SubmittalFilter): Submittal[] {
  const words = fold(f.query ?? '')
    .split(/\s+/)
    .filter(Boolean);
  return rows.filter((s) => {
    if (f.status && f.status !== 'all' && s.status !== f.status) return false;
    if (f.client && f.client !== 'all' && s.client !== f.client) return false;
    if (!words.length) return true;
    const hay = fold(`${s.candidate} ${s.job} ${s.client}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Client answers to act on first, then your approvals, then follow-ups due, then the most recently submitted. */
export function sortSubmittals(rows: readonly Submittal[], now: Date): Submittal[] {
  const replies = new Set(repliesWaiting(rows));
  const rank = (s: Submittal) =>
    replies.has(s) ? 0 : NEEDS_YOU.includes(s.status) ? 1 : followUpDue(s, now) ? 2 : 3;
  const t = (s: Submittal) => (s.submittedAt ? Date.parse(s.submittedAt) : Infinity);
  return [...rows].sort((a, b) => rank(a) - rank(b) || t(b) - t(a));
}

export interface SubmittalStats {
  submittedThisWeek: number;
  /** Share of submitted people who reached interview or offer, 0 to 1, or null with none. */
  submitToInterview: number | null;
  waitingOnClients: number;
  followUpsDue: number;
  /** Median hours from shortlist to submit, or null with no pairs. */
  medianHoursToSubmit: number | null;
}

export function submittalStats(rows: readonly Submittal[], now: Date): SubmittalStats {
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const submitted = rows.filter((s) => s.submittedAt && s.status !== 'withdrawn');
  const reached = submitted.filter((s) => s.status === 'interview' || s.status === 'offer');
  const hours = rows
    .filter((s) => s.shortlistedAt && s.submittedAt)
    .map((s) => (Date.parse(s.submittedAt!) - Date.parse(s.shortlistedAt!)) / 3_600_000)
    .sort((a, b) => a - b);
  const mid = hours.length >> 1;
  return {
    submittedThisWeek: rows.filter((s) => s.submittedAt && Date.parse(s.submittedAt) >= weekAgo)
      .length,
    submitToInterview: submitted.length ? reached.length / submitted.length : null,
    waitingOnClients: rows.filter((s) => s.status === 'client-reviewing').length,
    followUpsDue: rows.filter((s) => followUpDue(s, now)).length,
    medianHoursToSubmit: hours.length
      ? hours.length % 2
        ? hours[mid]!
        : (hours[mid - 1]! + hours[mid]!) / 2
      : null,
  };
}

/** Clients in first-seen order, for the client filter. */
export const clientsOf = (rows: readonly Submittal[]): string[] => [
  ...new Set(rows.map((s) => s.client)),
];

/** "$92.50/hr", "$95/hr", or "Not set". */
export function formatBillRate(rate: number | undefined): string {
  if (rate === undefined) return 'Not set';
  return `$${Number.isInteger(rate) ? rate : rate.toFixed(2)}/hr`;
}

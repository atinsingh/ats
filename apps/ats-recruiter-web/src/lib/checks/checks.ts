/** Pure helpers for the background checks screen (IATS-233). No value imports. */

export type CheckKind =
  | 'IDENTITY'
  | 'CRIMINAL_CANADA'
  | 'CRIMINAL_US'
  | 'EMPLOYMENT'
  | 'EDUCATION'
  | 'REFERENCES'
  | 'DRIVING_RECORD';
export type CheckStatus =
  | 'ORDERING'
  | 'ORDER_FAILED'
  | 'INVITED'
  | 'IN_PROGRESS'
  | 'ACTION_REQUIRED'
  | 'COMPLETE'
  | 'CANCELLED'
  | 'EXPIRED';
export type CheckResult = 'CLEAR' | 'REVIEW' | 'CRITERIA_NOT_MET' | 'RESTRICTED' | 'NOT_APPLICABLE';
export type AdverseStage = 'PRE_NOTICE_SENT' | 'DISPUTED' | 'FINAL_NOTICE_SENT' | 'WITHDRAWN';
export type NoticeChannel = 'EMAIL' | 'MAIL' | 'IN_PERSON';

export type Adverse = {
  decision: 'PROCEED' | 'ADVERSE_ACTION' | null;
  stage: AdverseStage | null;
  preNoticeSentAt: string | null;
  waitUntil: string | null;
  disputeOpenedAt: string | null;
  finalNoticeSentAt: string | null;
  noticeChannel: NoticeChannel | null;
  assessmentNote: string | null;
  decidedAt: string | null;
  decidedByUserId: string | null;
};

export type Check = {
  id: string;
  applicationId: string;
  jobId: string;
  candidateProfileId: string;
  provider: string;
  kinds: CheckKind[];
  status: CheckStatus;
  result: CheckResult | null;
  needsReview: boolean;
  failureCode: string | null;
  orderedAt: string;
  resultReceivedAt: string | null;
  closedAt: string | null;
  reportUrl: string | null;
  adverse: Adverse | null;
};

export type Settings = { provider: string; providerGroupId: string | null; adverseWaitBusinessDays: number; saved: boolean };

export type Tone = 'danger' | 'warning' | 'muted' | 'ok' | 'info';

export const KINDS: { kind: CheckKind; label: string; hint: string }[] = [
  { kind: 'IDENTITY', label: 'Identity', hint: 'Confirms the person is who they say they are' },
  { kind: 'CRIMINAL_CANADA', label: 'Criminal record (Canada)', hint: 'Only where the job justifies it' },
  { kind: 'CRIMINAL_US', label: 'Criminal record (US)', hint: 'Only where the job justifies it' },
  { kind: 'EMPLOYMENT', label: 'Employment history', hint: 'Confirms past employers and dates' },
  { kind: 'EDUCATION', label: 'Education', hint: 'Confirms degrees and diplomas' },
  { kind: 'REFERENCES', label: 'References', hint: 'Partner collects references online' },
  { kind: 'DRIVING_RECORD', label: 'Driving record', hint: 'For driving roles only' },
];

export const MIN_NOTE = 20;
export const MAX_NOTE = 4000;

export function kindText(k: CheckKind): string {
  return KINDS.find((x) => x.kind === k)?.label ?? k;
}

export function providerText(p: string): string {
  if (p === 'certn') return 'Certn';
  if (p === 'mock') return 'Test partner';
  return p;
}

export function statusText(s: CheckStatus): { text: string; tone: Tone } {
  switch (s) {
    case 'ORDERING':
      return { text: 'Sending to partner', tone: 'muted' };
    case 'ORDER_FAILED':
      return { text: 'Partner refused the order', tone: 'danger' };
    case 'INVITED':
      return { text: 'Waiting for the candidate', tone: 'info' };
    case 'IN_PROGRESS':
      return { text: 'Partner is checking', tone: 'info' };
    case 'ACTION_REQUIRED':
      return { text: 'Action needed at the partner', tone: 'warning' };
    case 'COMPLETE':
      return { text: 'Complete', tone: 'ok' };
    case 'CANCELLED':
      return { text: 'Cancelled', tone: 'muted' };
    default:
      return { text: 'Invite expired', tone: 'muted' };
  }
}

/** The partner's result in plain words. Never phrased as a decision. */
export function resultText(r: CheckResult | null): { text: string; tone: Tone } | null {
  switch (r) {
    case null:
      return null;
    case 'CLEAR':
      return { text: 'Nothing found', tone: 'ok' };
    case 'REVIEW':
      return { text: 'Read the report', tone: 'warning' };
    case 'CRITERIA_NOT_MET':
      return { text: "Outside your firm's criteria: read the report", tone: 'warning' };
    case 'RESTRICTED':
      return { text: 'Read at the partner', tone: 'muted' };
    default:
      return { text: 'Not scored', tone: 'muted' };
  }
}

/** Statuses that block a new order for the same application (CheckStatus.OPEN in the service). */
const OPEN: ReadonlySet<CheckStatus> = new Set(['ORDERING', 'INVITED', 'IN_PROGRESS', 'ACTION_REQUIRED']);

/** The check already under way for an application, if any: the page shows it instead of an order form. */
export function openCheckFor<C extends Pick<Check, 'applicationId' | 'status'>>(
  checks: readonly C[],
  applicationId: string,
): C | null {
  return checks.find((c) => c.applicationId === applicationId && OPEN.has(c.status)) ?? null;
}

export type Bucket = 'decide' | 'waiting' | 'done';

/** Which list a check belongs in. "decide" means a person has something to do now or soon. */
export function bucketOf(c: Pick<Check, 'status' | 'result' | 'adverse'>): Bucket {
  const stage = c.adverse?.stage ?? null;
  if (stage === 'PRE_NOTICE_SENT' || stage === 'DISPUTED') return 'decide';
  if (c.status === 'COMPLETE' && !c.adverse?.decision) return 'decide';
  if (c.status === 'ACTION_REQUIRED' || c.status === 'ORDER_FAILED') return 'decide';
  if (c.status === 'ORDERING' || c.status === 'INVITED' || c.status === 'IN_PROGRESS') return 'waiting';
  return 'done';
}

export type Step = 'refresh' | 'cancel' | 'proceed' | 'preNotice' | 'dispute' | 'resolve' | 'final';

/** The steps a recruiter can take, in display order. Mirrors the server's rules. */
export function stepsFor(c: Pick<Check, 'status' | 'result' | 'adverse' | 'provider'>): Step[] {
  const out: Step[] = [];
  const open = c.status === 'INVITED' || c.status === 'IN_PROGRESS' || c.status === 'ACTION_REQUIRED';
  if (open) {
    out.push('refresh');
    out.push('cancel');
    return out;
  }
  if (c.status !== 'COMPLETE') return out;
  const stage = c.adverse?.stage ?? null;
  const decision = c.adverse?.decision ?? null;
  const adverseOk = c.result === 'REVIEW' || c.result === 'CRITERIA_NOT_MET';
  if (stage === 'FINAL_NOTICE_SENT') return out;
  if (stage === 'PRE_NOTICE_SENT') return adverseOk ? ['proceed', 'dispute', 'final'] : ['proceed'];
  if (stage === 'DISPUTED') return ['refresh', 'proceed', 'resolve'];
  if (decision) return out;
  out.push('proceed');
  if (adverseOk) out.push('preNotice');
  return out;
}

/** Whether the waiting period is over, with the words to show. */
export function waitText(waitUntil: string | null, now: Date): { over: boolean; text: string } {
  if (!waitUntil) return { over: false, text: '' };
  const end = new Date(waitUntil);
  if (Number.isNaN(end.getTime())) return { over: false, text: 'Waiting period end unknown' };
  if (end.getTime() <= now.getTime()) return { over: true, text: 'Waiting period over' };
  return { over: false, text: `Candidate can respond until ${dateTimeText(waitUntil)}` };
}

export function canOrder(kinds: CheckKind[], email: string, disclosure: boolean): string | null {
  if (kinds.length === 0) return 'Choose at least one check.';
  if (!/^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/.test(email.trim())) return "Enter the candidate's email; the partner sends the invite there.";
  if (!disclosure) return 'Confirm you told the candidate a background check will be run.';
  return null;
}

export function noteProblem(note: string): string | null {
  const t = note.trim();
  if (t.length < MIN_NOTE) {
    return 'Write your assessment: how the record relates to this job, how long ago it was, and any rehabilitation.';
  }
  if (t.length > MAX_NOTE) return `Keep the assessment under ${MAX_NOTE} characters.`;
  return null;
}

/** Messages for failed calls. The server's own message is used for 400 and 409 where it explains the rule. */
export function checksFailureMessage(status: number, serverMessage?: string | null, admin = false): string {
  if (status === 401 || status === 403) {
    return admin ? 'Only a firm administrator can change these settings.' : 'You do not have access to background checks.';
  }
  if (status === 404) return 'That check was not found. Refresh the page.';
  if ((status === 400 || status === 409 || status === 502) && serverMessage) return serverMessage;
  if (status === 409) return 'That step is not allowed right now. Refresh the page.';
  if (status === 502) return 'The background check partner did not answer. Try again in a minute.';
  if (status === 0) return 'The application service could not be reached. Try again in a minute.';
  return 'That did not work. Try again in a minute.';
}

export function dateText(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
}

export function dateTimeText(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('en-CA', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'America/Toronto',
      });
}

/** Application stages where an identity-only check can be ordered, before any offer (IATS-248). */
export const IDENTITY_STAGES = ['INTERVIEW_SCHEDULED', 'INTERVIEWED'] as const;

export function canOfferIdentityCheck(applicationStatus: string): boolean {
  return (IDENTITY_STAGES as readonly string[]).includes(applicationStatus);
}

/**
 * The newest identity check for an application, in words for the candidate page. A person reads
 * it before the final interview; it never moves the application.
 */
export function identitySummary(
  checks: Pick<Check, 'kinds' | 'status' | 'result' | 'orderedAt'>[],
): { text: string; tone: Tone; active: boolean } | null {
  const latest = checks
    .filter((c) => c.kinds.includes('IDENTITY'))
    .sort((a, b) => Date.parse(b.orderedAt) - Date.parse(a.orderedAt))[0];
  if (!latest) return null;
  // A cancelled, expired or refused check can be ordered again.
  const active = !['CANCELLED', 'EXPIRED', 'ORDER_FAILED'].includes(latest.status);
  if (latest.status !== 'COMPLETE') {
    const s = statusText(latest.status);
    return { text: `Identity check: ${s.text.toLowerCase()}`, tone: s.tone, active };
  }
  if (latest.result === 'CLEAR') return { text: 'Identity confirmed by the partner', tone: 'ok', active };
  return { text: 'Identity check needs a person to review the report', tone: 'warning', active };
}

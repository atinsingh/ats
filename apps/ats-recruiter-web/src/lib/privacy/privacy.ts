/** Pure helpers for the privacy requests and retention screen (IATS-211). No value imports. */

export type RequestKind = 'ACCESS' | 'DELETION' | 'RETENTION';
export type RequestStatus = 'OPEN' | 'COMPLETED' | 'DECLINED';

export type PrivacyRequest = {
  id: string;
  candidateProfileId: string;
  candidateName: string | null;
  kind: RequestKind;
  status: RequestStatus;
  requesterContact: string | null;
  note: string | null;
  receivedAt: string;
  dueAt: string;
  completedAt: string | null;
};

export type RetentionRule = { retentionMonths: number; isDefault: boolean };
export type DueCandidate = { candidateProfileId: string; fullName: string | null; lastActivityAt: string };
export type PurgeResult = { purged: number; stillDue: number };

export type Tone = 'danger' | 'warning' | 'muted' | 'ok';

export const MIN_MONTHS = 6;
export const MAX_MONTHS = 120;
export const HOLD_MONTHS = 12;
export const ERASE_WORD = 'ERASE';
export const PURGE_WORD = 'PURGE';

const DAY = 86_400_000;

export function kindText(kind: RequestKind): string {
  switch (kind) {
    case 'ACCESS':
      return 'Access';
    case 'DELETION':
      return 'Deletion';
    default:
      return 'Retention';
  }
}

/** Where an open request stands against its deadline; closed ones say how they ended. */
export function dueText(r: Pick<PrivacyRequest, 'status' | 'dueAt'>, now: Date): { text: string; tone: Tone } {
  if (r.status === 'COMPLETED') return { text: 'Done', tone: 'ok' };
  if (r.status === 'DECLINED') return { text: 'Declined', tone: 'muted' };
  const days = Math.ceil((new Date(r.dueAt).getTime() - now.getTime()) / DAY);
  if (Number.isNaN(days)) return { text: 'Due date unknown', tone: 'warning' };
  if (days < 0) return { text: `Overdue by ${-days} ${-days === 1 ? 'day' : 'days'}`, tone: 'danger' };
  if (days === 0) return { text: 'Due today', tone: 'danger' };
  if (days <= 7) return { text: `Due in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warning' };
  return { text: `Due in ${days} days`, tone: 'muted' };
}

/** A whole number of months inside the allowed range, or null. */
export function parseMonths(value: string): number | null {
  const t = value.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= MIN_MONTHS && n <= MAX_MONTHS ? n : null;
}

/** The hold end date: the same day `months` from now, as an ISO instant. */
export function holdUntil(now: Date, months = HOLD_MONTHS): string {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
}

/** Typed confirmation for steps that cannot be undone. Case and surrounding spaces don't matter. */
export function confirmed(typed: string, word: string): boolean {
  return typed.trim().toUpperCase() === word;
}

/** The actions a recruiter can take on a request, in display order. */
export function actionsFor(r: Pick<PrivacyRequest, 'kind' | 'status'>): ('export' | 'erase' | 'decline')[] {
  if (r.status !== 'OPEN') return [];
  if (r.kind === 'ACCESS') return ['export', 'decline'];
  if (r.kind === 'DELETION') return ['erase', 'decline'];
  return [];
}

export function privacyFailureMessage(status: number, admin = false): string {
  if (status === 403 || status === 401) {
    return admin ? 'Only a firm administrator can do this.' : 'You do not have access to privacy requests.';
  }
  if (status === 404) return 'That request or person was not found. Refresh the page.';
  if (status === 409) return 'This request is no longer open, or the person has already been erased. Refresh the page.';
  if (status === 422) return 'Check the details and try again.';
  if (status === 0) return 'The candidate service could not be reached. Try again in a minute.';
  return 'That did not work. Try again in a minute.';
}

export function dateText(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
}

/**
 * Whether this person may export, erase or decline (IATS-246). Local demo mode has no session, so
 * no roles: the buttons stay and the service decides.
 */
export function canDecidePrivacy(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return true;
  return roles.some((r) => r === 'TENANT_ADMIN' || r === 'COMPLIANCE_ADMIN' || r === 'SUPER_ADMIN');
}

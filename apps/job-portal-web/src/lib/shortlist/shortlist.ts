/**
 * Client shortlist links (IATS-239): a client's hiring contact sees the people a firm submitted
 * for one order and answers Interview or Pass. Pure helpers; no value imports so node --test loads
 * this file directly.
 */

export type ClientStatus = 'WAITING' | 'ASKED' | 'INTERVIEW' | 'PASSED' | 'WITHDRAWN';
export type ShortlistPerson = {
  submittalId: string;
  name: string;
  summary: string | null;
  status: ClientStatus;
  /** Also true for a short while after an answer, so a mis-tap can be changed. */
  canAnswer: boolean;
};
export type ShortlistView = {
  contactName: string;
  jobId: string;
  expiresAt: string;
  open: boolean;
  people: ShortlistPerson[];
};
export type Decision = 'INTERVIEW' | 'PASS' | 'MORE_INFO';

export type PassReason = 'SKILLS' | 'PAY' | 'LOCATION' | 'TIMING' | 'FIT';

/** Asked after a pass is saved. Skipping it is fine. */
export const PASS_REASONS: readonly [PassReason, string][] = [
  ['SKILLS', 'Skills or experience'],
  ['PAY', 'Pay or rate'],
  ['LOCATION', 'Location'],
  ['TIMING', 'Timing'],
  ['FIT', 'Not the right fit'],
];

/** The service refuses a longer note. */
export const MAX_NOTE = 200;

export const STATUS_TEXT: Record<ClientStatus, string> = {
  WAITING: 'Waiting for your answer',
  ASKED: 'You asked a question. The answer will show here',
  INTERVIEW: 'You asked to interview',
  PASSED: 'You passed',
  WITHDRAWN: 'No longer available',
};

/** Only these fields leave the browser; anything else in the request is dropped. */
export function cleanResponse(
  input: unknown,
): { submittalId: string; decision: Decision; reason: PassReason | null; note: string | null } | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const id = typeof o.submittalId === 'string' && /^[0-9a-f-]{36}$/i.test(o.submittalId) ? o.submittalId : null;
  const decision = o.decision === 'INTERVIEW' || o.decision === 'PASS' || o.decision === 'MORE_INFO'
      ? o.decision
      : null;
  if (!id || !decision) return null;
  const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, MAX_NOTE) : null;
  const reason = decision === 'PASS' ? (PASS_REASONS.find(([r]) => r === o.reason)?.[0] ?? null) : null;
  return { submittalId: id, decision, reason, note };
}

export function waitingCount(view: ShortlistView): number {
  return view.people.filter((p) => p.canAnswer && (p.status === 'WAITING' || p.status === 'ASKED')).length;
}

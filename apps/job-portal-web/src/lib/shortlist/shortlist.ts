/**
 * Client shortlist links (IATS-239): a client's hiring contact sees the people a firm submitted
 * for one order and answers Interview or Pass. Pure helpers; no value imports so node --test loads
 * this file directly.
 */

export type ClientStatus = 'WAITING' | 'INTERVIEW' | 'PASSED' | 'WITHDRAWN';
export type ShortlistPerson = {
  submittalId: string;
  name: string;
  summary: string | null;
  status: ClientStatus;
  canAnswer: boolean;
};
export type ShortlistView = {
  contactName: string;
  jobId: string;
  expiresAt: string;
  open: boolean;
  people: ShortlistPerson[];
};
export type Decision = 'INTERVIEW' | 'PASS';

export const STATUS_TEXT: Record<ClientStatus, string> = {
  WAITING: 'Waiting for your answer',
  INTERVIEW: 'You asked to interview',
  PASSED: 'You passed',
  WITHDRAWN: 'No longer available',
};

/** Only these fields leave the browser; anything else in the request is dropped. */
export function cleanResponse(input: unknown): { submittalId: string; decision: Decision; note: string | null } | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const id = typeof o.submittalId === 'string' && /^[0-9a-f-]{36}$/i.test(o.submittalId) ? o.submittalId : null;
  const decision = o.decision === 'INTERVIEW' || o.decision === 'PASS' ? o.decision : null;
  if (!id || !decision) return null;
  const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 1000) : null;
  return { submittalId: id, decision, note };
}

export function waitingCount(view: ShortlistView): number {
  return view.people.filter((p) => p.canAnswer).length;
}

/**
 * Pure helpers for the Trust review list (IATS-227). No value imports so node --test can load this
 * file directly.
 */

export type TrustReviewItem = {
  candidateProfileId: string;
  fullName: string;
  level: 'HIGH' | 'MEDIUM';
  signalCodes: string[];
  computedAt: string;
};

const SIGNAL_TEXT: Record<string, string> = {
  SHARED_RESUME_FILE: 'Same resume file as someone else',
  SIMILAR_RESUME_TEXT: 'Resume text mostly copied from someone else',
  SHARED_PHONE: 'Phone number used by someone else',
  RESUME_EMAIL_BELONGS_TO_OTHER: "Resume email belongs to someone else",
  OTHER_NAME_ON_EMAIL: 'Applied with this email under another name',
  APPLICATION_BURST: 'Many applications in a day',
  HIDDEN_TEXT: 'Hidden text in the file',
  HIDDEN_INSTRUCTIONS: 'Instructions aimed at AI screening',
  FUTURE_DATE: 'Dates in the future',
  KEYWORD_STUFFING: 'Keyword stuffing',
  CHANGED_WORK_HISTORY: 'Job dates differ between their resumes',
  END_BEFORE_START: 'A job ends before it starts',
  INVISIBLE_CHARACTERS: 'Invisible characters in the text',
  DISPOSABLE_EMAIL: 'Throwaway email address',
};

/** Plain words for a signal code; unknown codes are shown as written, never dropped. */
export function signalText(code: string): string {
  return SIGNAL_TEXT[code] ?? code.replaceAll('_', ' ').toLowerCase();
}

export function levelText(level: TrustReviewItem['level']): { label: string; tone: 'danger' | 'warning' } {
  return level === 'HIGH' ? { label: 'Look closely', tone: 'danger' } : { label: 'Check', tone: 'warning' };
}

export function reviewFailureMessage(status: number): string {
  if (status === 401 || status === 403) return 'You are signed out or not allowed to see Trust for this firm.';
  return 'The Trust review list could not be loaded. Try again in a moment.';
}

/** IATS-236: how the firm's flags turned out. */
export type TrustOutcomes = { waiting: number; concerns: number; cleared: number; seenWithoutOutcome: number };
export type ReviewOutcome = 'CONCERN' | 'CLEARED';

/** One plain sentence on how flags turned out, or null before anyone has concluded anything. */
export function outcomesText(o: TrustOutcomes): string | null {
  const concluded = o.concerns + o.cleared;
  if (concluded === 0) return null;
  const share = Math.round((o.concerns / concluded) * 100);
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
  return `Of ${people(concluded)} your team concluded on, ${o.concerns} ${o.concerns === 1 ? 'was a real concern' : 'were real concerns'} (${share}%) and ${o.cleared} looked fine.`;
}

import type {
  InterviewDebriefRound,
  InterviewFocusArea,
  InterviewKitInput,
  InterviewType,
} from '@jobocate/api-sdk';

/**
 * Pure helpers behind the interview platform screens (IATS-244): kit editing, scorecards,
 * booking links and the debrief. They mirror the service's rules so people see a problem before
 * they send, but the service stays the judge.
 */

export const RUBRIC_LEVELS = ['1', '2', '3', '4'] as const;
export const MAX_AREAS = 10;
export const MAX_QUESTIONS = 10;
export const MAX_TEXT = 500;
export const MAX_SLOTS = 20;

export const TYPE_TEXT: Record<InterviewType, string> = {
  PHONE: 'Phone screen',
  VIDEO: 'Video interview',
  ONSITE: 'On-site interview',
  TECHNICAL: 'Technical interview',
  PANEL: 'Panel interview',
};

/** What a 1 to 4 means by default; firms rewrite these per focus area. */
export const DEFAULT_RUBRIC: InterviewFocusArea['rubric'] = {
  '1': 'No evidence, or evidence against',
  '2': 'Some evidence, with help or only in theory',
  '3': 'Clear evidence from their own work',
  '4': 'Strong evidence; could teach others',
};

/** A short key from a focus area's name: "System design" becomes "system-design". */
export function keyFromName(name: string, taken: readonly string[] = []): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'area';
  const start = /^[a-z0-9]/.test(base) ? base : `a-${base}`;
  let key = start;
  for (let n = 2; taken.includes(key); n++) key = `${start}-${n}`;
  return key;
}

export function emptyArea(taken: readonly string[] = []): InterviewFocusArea {
  return { key: keyFromName('area', taken), name: '', description: '', questions: [''], rubric: { ...DEFAULT_RUBRIC } };
}

/** The first problem with a kit, in the words the editor shows, or null when it can be saved. */
export function kitProblem(kit: Pick<InterviewKitInput, 'name' | 'durationMinutes' | 'focusAreas'>): string | null {
  if (!kit.name.trim()) return 'Give the round a name.';
  if (kit.name.trim().length > 120) return 'Keep the round name to 120 characters.';
  const d = kit.durationMinutes ?? 45;
  if (!Number.isInteger(d) || d < 10 || d > 480) return 'A round lasts from 10 to 480 minutes.';
  if (kit.focusAreas.length === 0) return 'Add at least one focus area.';
  if (kit.focusAreas.length > MAX_AREAS) return `A round can have at most ${MAX_AREAS} focus areas.`;
  const keys = new Set<string>();
  for (const a of kit.focusAreas) {
    const label = a.name.trim() || 'A focus area';
    if (!a.name.trim()) return 'Every focus area needs a name.';
    if (keys.has(a.key)) return `Two focus areas share the key "${a.key}".`;
    keys.add(a.key);
    const qs = a.questions.filter((q) => q.trim());
    if (qs.length > MAX_QUESTIONS) return `${label}: at most ${MAX_QUESTIONS} questions.`;
    if (qs.some((q) => q.length > MAX_TEXT)) return `${label}: keep each question to ${MAX_TEXT} characters.`;
    for (const level of RUBRIC_LEVELS) {
      const anchor = a.rubric[level]?.trim();
      if (!anchor) return `${label}: describe what a ${level} looks like.`;
      if (anchor.length > MAX_TEXT) return `${label}: keep each rubric line to ${MAX_TEXT} characters.`;
    }
  }
  return null;
}

/** The kit as the service wants it: trimmed, blank questions dropped. */
export function cleanKit(kit: InterviewKitInput): InterviewKitInput {
  return {
    ...kit,
    name: kit.name.trim(),
    focusAreas: kit.focusAreas.map((a) => ({
      key: a.key,
      name: a.name.trim(),
      description: a.description?.trim() || null,
      questions: a.questions.map((q) => q.trim()).filter(Boolean),
      rubric: {
        '1': a.rubric['1'].trim(),
        '2': a.rubric['2'].trim(),
        '3': a.rubric['3'].trim(),
        '4': a.rubric['4'].trim(),
      },
    })),
  };
}

export type ScoreDraft = { area: string; score: number | null; note: string };

/** The first problem with a kit scorecard, or null. A score needs its evidence. */
export function scorecardProblem(draft: readonly ScoreDraft[], areaNames: ReadonlyMap<string, string>): string | null {
  if (draft.every((d) => d.score === null)) return 'Score at least one focus area, or mark the others as not assessed.';
  for (const d of draft) {
    if (d.score !== null && !d.note.trim()) {
      return `Add what you saw or heard behind your score for ${areaNames.get(d.area) ?? d.area}.`;
    }
    if (d.note.length > 2000) return 'Keep each evidence note to 2,000 characters.';
  }
  return null;
}

/** The candidate's booking page on the job portal. The token is the only secret in it. */
export function bookingUrl(portalBase: string, token: string): string {
  return `${portalBase.replace(/\/$/, '')}/interviews/book/${encodeURIComponent(token)}`;
}

/** A client interviewer's scorecard page on the job portal. */
export function guestUrl(portalBase: string, token: string): string {
  return `${portalBase.replace(/\/$/, '')}/interviews/score/${encodeURIComponent(token)}`;
}

/**
 * Turns the offer form's local date and time rows ("2026-12-03", "14:30") in the firm's time
 * zone into instants. Rows that are blank are skipped; duplicates are dropped.
 */
export function slotInstants(
  rows: readonly { date: string; time: string }[],
  toIso: (date: string, time: string) => string,
): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (!r.date || !r.time) continue;
    out.add(toIso(r.date, r.time));
  }
  return [...out].sort();
}

/** The first problem with offered times, or null. */
export function slotsProblem(isoStarts: readonly string[], now: Date): string | null {
  if (isoStarts.length === 0) return 'Offer at least one time.';
  if (isoStarts.length > MAX_SLOTS) return `Offer at most ${MAX_SLOTS} times.`;
  const soonest = now.getTime() + 2 * 60 * 60 * 1000;
  const latest = now.getTime() + 60 * 24 * 60 * 60 * 1000;
  for (const s of isoStarts) {
    const t = Date.parse(s);
    if (Number.isNaN(t)) return 'One of the times is not a real date.';
    if (t < soonest) return 'Offer times at least 2 hours from now.';
    if (t > latest) return 'Offer times within the next 60 days.';
  }
  return null;
}

export type DebriefCell = { who: string; score: number | null; note: string | null };

/**
 * One debrief row per focus area, each person's score and evidence side by side. Deliberately no
 * average or total: the people in the debrief weigh the evidence.
 */
export function debriefRows(
  round: Pick<InterviewDebriefRound, 'areas' | 'guests'>,
  names: ReadonlyMap<string, string>,
): { key: string; name: string; cells: DebriefCell[] }[] {
  const guestNames = new Map(round.guests.map((g) => [g.guestLinkId, g.organization ? `${g.name} (${g.organization})` : g.name]));
  return round.areas.map((a) => ({
    key: a.key,
    name: a.name,
    cells: a.scores.map((s) => ({
      who: s.guestLinkId
        ? guestNames.get(s.guestLinkId) ?? 'Client interviewer'
        : (s.interviewerUserId && names.get(s.interviewerUserId)) || 'Teammate',
      score: s.score,
      note: s.note ?? null,
    })),
  }));
}

export function scoreText(score: number | null): string {
  return score === null ? 'Not assessed' : `${score} of 4`;
}

/** Plain words for a failed call to the interview APIs. */
export function interviewFailureMessage(status: number, message?: string | null): string {
  if (status === 0) return 'Could not reach the interview service. Check your connection and try again.';
  if (status === 403) return message ?? 'Your role cannot do this.';
  if (status === 404) return message ?? 'Not found. It may have been removed.';
  if (status === 400 || status === 409) return message ?? 'That could not be saved. Check the form and try again.';
  return 'The interview service had a problem. Try again in a minute.';
}

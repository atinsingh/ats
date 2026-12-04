/**
 * Pure helpers behind the portal's interview pages (IATS-245): a candidate booking an offered
 * time, and a client interviewer sending a scorecard. The service checks everything again.
 */

export type InterviewType = 'PHONE' | 'VIDEO' | 'ONSITE' | 'TECHNICAL' | 'PANEL';

export const TYPE_TEXT: Record<InterviewType, string> = {
  PHONE: 'Phone call',
  VIDEO: 'Video interview',
  ONSITE: 'In-person interview',
  TECHNICAL: 'Technical interview',
  PANEL: 'Panel interview',
};

/** What the candidate's link shows. No firm, application or interviewer ids. */
export type BookingView = {
  jobId: string;
  type: InterviewType;
  durationMinutes: number;
  location: string | null;
  status: 'OPEN' | 'BOOKED' | 'DECLINED' | 'WITHDRAWN';
  expiresAt: string;
  openSlots: string[];
  bookedStart: string | null;
  canChange: boolean;
};

export type FocusArea = {
  key: string;
  name: string;
  description?: string | null;
  questions: string[];
  rubric: { '1': string; '2': string; '3': string; '4': string };
};

/** What a client interviewer's link shows. Never anyone else's scores. */
export type GuestView = {
  guestName: string;
  jobId: string;
  type: InterviewType;
  status: string;
  scheduledStart: string;
  scheduledEnd: string;
  kitName: string | null;
  focusAreas: FocusArea[] | null;
  submitted: boolean;
  canSubmit: boolean;
};

/** Link tokens are 32 random bytes in base64url. Anything else never reaches a backend. */
export function isLinkToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(token);
}

/** A time zone the browser reported, if the runtime knows it; otherwise null. */
export function safeTimeZone(tz: string | null | undefined): string | null {
  if (!tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** Offered times grouped by day in the viewer's time zone, soonest first. */
export function slotsByDay(
  slots: readonly string[],
  timeZone: string,
): { day: string; times: { iso: string; label: string }[] }[] {
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone, weekday: 'long', month: 'long', day: 'numeric' });
  const timeFmt = new Intl.DateTimeFormat('en-CA', { timeZone, hour: 'numeric', minute: '2-digit' });
  const out: { day: string; times: { iso: string; label: string }[] }[] = [];
  for (const iso of [...slots].sort()) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const day = dayFmt.format(d);
    const last = out[out.length - 1];
    const entry = { iso, label: timeFmt.format(d) };
    if (last && last.day === day) last.times.push(entry);
    else out.push({ day, times: [entry] });
  }
  return out;
}

export function whenText(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

/** Plain words for a failed booking or scorecard call. */
export function linkFailureMessage(status: number, message?: string | null): string {
  if (status === 0) return 'We could not reach the server. Check your connection and try again.';
  if (status === 404) return 'This link is not valid. Ask the person who sent it for a new one.';
  if (status === 409) return message ?? 'This link is closed or that time was just taken. Reload and try again.';
  if (status === 400 || status === 422) return message ?? 'Please check the form and try again.';
  if (status === 503) return 'This page is not available yet.';
  return 'Something went wrong on our side. Please try again in a minute.';
}

export type ScoreDraft = { area: string; score: number | null; note: string };

/** The first problem with a client interviewer's scorecard, or null. A score needs its evidence. */
export function guestScoreProblem(draft: readonly ScoreDraft[], names: ReadonlyMap<string, string>): string | null {
  if (draft.length && draft.every((d) => d.score === null)) {
    return 'Score at least one area, or mark the others as not assessed.';
  }
  for (const d of draft) {
    if (d.score !== null && (!Number.isInteger(d.score) || d.score < 1 || d.score > 4)) {
      return 'Scores go from 1 to 4.';
    }
    if (d.score !== null && !d.note.trim()) {
      return `Add what you saw or heard behind your score for ${names.get(d.area) ?? d.area}.`;
    }
    if (d.note.length > 2000) return 'Keep each note to 2,000 characters.';
  }
  return null;
}

export const RECOMMENDATIONS = ['STRONG_HIRE', 'HIRE', 'NO_HIRE', 'STRONG_NO_HIRE'] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

/**
 * The scorecard body the portal forwards, rebuilt from known fields only so a browser cannot add
 * anything else (such as another person's id).
 */
export function cleanGuestScorecard(input: unknown): {
  scores?: { area: string; score: number | null; note?: string }[];
  overallScore?: number;
  recommendation?: Recommendation;
  summary?: string;
} {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: ReturnType<typeof cleanGuestScorecard> = {};
  if (Array.isArray(o.scores)) {
    out.scores = o.scores.slice(0, 20).flatMap((s) => {
      if (!s || typeof s !== 'object') return [];
      const r = s as Record<string, unknown>;
      if (typeof r.area !== 'string' || r.area.length > 48) return [];
      const score = typeof r.score === 'number' ? r.score : null;
      const note = typeof r.note === 'string' && r.note.trim() ? r.note.slice(0, 2000) : undefined;
      return [{ area: r.area, score, ...(note ? { note } : {}) }];
    });
  }
  if (typeof o.overallScore === 'number') out.overallScore = o.overallScore;
  if (typeof o.recommendation === 'string' && (RECOMMENDATIONS as readonly string[]).includes(o.recommendation)) {
    out.recommendation = o.recommendation as Recommendation;
  }
  if (typeof o.summary === 'string' && o.summary.trim()) out.summary = o.summary.slice(0, 4000);
  return out;
}

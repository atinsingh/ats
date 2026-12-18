/**
 * AI first-round screen: the script the AI Recruiter follows on a short voice call, the consent
 * and timing rules before it may start, and the summary a recruiter reads afterwards. The AI asks
 * and records; it never scores the person overall, never rejects or advances them, and a person
 * can take over at any time. Pure and unit-tested (test/screen.test.ts).
 */

export interface ScreenRequirement {
  id: string;
  requirement: string;
  mustHave: boolean;
}

export interface ScreenJob {
  title: string;
  /** Shown to the candidate only when the client is not blind. */
  client?: string;
  employment: 'contract' | 'permanent';
  location: string;
  /** Country the work is in, for the work-entitlement question, e.g. "Canada". */
  country: string;
  /** Pay range the firm is allowed to share, e.g. "$70 to $80 an hour". */
  payRange?: string;
  requirements: ScreenRequirement[];
}

export type FactKey = 'work-entitlement' | 'availability' | 'pay' | 'location';

export const FACT_LABEL: Record<FactKey, string> = {
  'work-entitlement': 'Entitled to work',
  availability: 'Available from',
  pay: 'Pay expectation',
  location: 'Location and travel',
};

export type QuestionKind =
  | 'disclosure'
  | 'requirement'
  | 'fact'
  | 'custom'
  | 'candidate-questions'
  | 'close';

export interface ScreenQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  /** Asked once if the first answer is short. */
  followUp?: string;
  requirementId?: string;
  mustHave?: boolean;
  fact?: FactKey;
}

/** Most requirement questions on one call, so it stays near ten minutes. */
export const MAX_REQUIREMENT_QUESTIONS = 5;
/** Rough minutes per question, for the length shown to the candidate. */
const MINUTES: Record<QuestionKind, number> = {
  disclosure: 1,
  requirement: 1.5,
  fact: 0.5,
  custom: 1,
  'candidate-questions': 1.5,
  close: 0.5,
};

/**
 * Words that point at protected grounds under Ontario's Human Rights Code, the Canadian Human
 * Rights Act and US EEO law. A question that matches is not asked; the recruiter is told why.
 */
const PROTECTED: { pattern: RegExp; ground: string }[] = [
  {
    pattern: /\b(how old|your age|date of birth|born in|year you graduated|retire)/i,
    ground: 'age',
  },
  {
    pattern:
      /\b(married|marital|spouse|husband|wife|partner's|children|kids|pregnan|family plans|childcare)/i,
    ground: 'family or marital status',
  },
  {
    pattern: /\b(religio|church|mosque|temple|synagogue|pray|holy days)/i,
    ground: 'religion or creed',
  },
  {
    pattern:
      /\b(where are you from|nationality|citizen of|country of origin|accent|first language|native speaker|ethnic|race)/i,
    ground: 'place of origin, ethnicity or citizenship',
  },
  {
    pattern: /\b(disabilit|medical|health condition|sick days|medication|mental health|injur)/i,
    ground: 'disability or health',
  },
  {
    pattern: /\b(sexual orientation|gay|lesbian|transgender|gender identity)/i,
    ground: 'sexual orientation or gender identity',
  },
  {
    pattern: /\b(criminal record|arrested|convicted|pardon)/i,
    ground: 'record of offences (only through a background check, after an offer)',
  },
  { pattern: /\b(union member|politic)/i, ground: 'union or political views' },
];

/** The protected ground a question touches, or null when it is safe to ask. */
export function protectedGround(text: string): string | null {
  return PROTECTED.find((p) => p.pattern.test(text))?.ground ?? null;
}

export function disclosure(firm: string, recruiter: string): string {
  return (
    `Hi, I'm the AI assistant for ${firm}, calling on behalf of ${recruiter}. ` +
    'This call is recorded and transcribed so that a person can review it. ' +
    'I only ask the questions and take notes. I do not decide anything about your application: ' +
    `${recruiter} reads every answer. ` +
    'You can ask to speak to a person, or say stop, at any time. Is it OK to continue?'
  );
}

export interface ScriptResult {
  questions: ScreenQuestion[];
  minutes: number;
  /** Custom questions that were left out, and why. */
  refused: { prompt: string; ground: string }[];
  /** Requirements left out because the call would run long. */
  skipped: ScreenRequirement[];
}

/**
 * The call script: disclosure, then the must-haves (nice-to-haves only if there is room), the
 * firm's own questions that pass the protected-grounds check, the practical facts, the
 * candidate's own questions, and a close that says what happens next.
 */
export function buildScript(
  job: ScreenJob,
  firm: string,
  recruiter: string,
  custom: readonly string[] = [],
): ScriptResult {
  const questions: ScreenQuestion[] = [
    { id: 'disclosure', kind: 'disclosure', prompt: disclosure(firm, recruiter) },
  ];
  const ordered = [...job.requirements].sort((a, b) => Number(b.mustHave) - Number(a.mustHave));
  const asked = ordered.slice(0, MAX_REQUIREMENT_QUESTIONS);
  for (const r of asked) {
    questions.push({
      id: `req-${r.id}`,
      kind: 'requirement',
      requirementId: r.id,
      mustHave: r.mustHave,
      prompt: `Tell me about a time you worked with ${r.requirement}. What did you do yourself?`,
      followUp: 'Could you give me one more detail, such as the size of the project or the result?',
    });
  }

  const refused: ScriptResult['refused'] = [];
  custom
    .map((c) => c.trim())
    .filter(Boolean)
    .forEach((prompt, i) => {
      const ground = protectedGround(prompt);
      if (ground) refused.push({ prompt, ground });
      else questions.push({ id: `custom-${i + 1}`, kind: 'custom', prompt });
    });

  questions.push(
    {
      id: 'fact-work-entitlement',
      kind: 'fact',
      fact: 'work-entitlement',
      prompt: `Are you legally entitled to work in ${job.country}? A yes or no is enough.`,
    },
    {
      id: 'fact-availability',
      kind: 'fact',
      fact: 'availability',
      prompt:
        job.employment === 'contract'
          ? 'When could you start, and how much notice do you need to give?'
          : 'When could you start, and what notice period do you have?',
    },
    {
      id: 'fact-pay',
      kind: 'fact',
      fact: 'pay',
      prompt: job.payRange
        ? `The role pays ${job.payRange}. Does that work for you?`
        : 'What pay are you looking for?',
    },
    {
      id: 'fact-location',
      kind: 'fact',
      fact: 'location',
      prompt: `The role is ${job.location}. Does that work for you?`,
    },
    {
      id: 'candidate-questions',
      kind: 'candidate-questions',
      prompt:
        'What would you like to know about the role? I will pass anything I cannot answer to your recruiter.',
    },
    {
      id: 'close',
      kind: 'close',
      prompt: `Thank you. ${recruiter} will read your answers and get back to you within two business days.`,
    },
  );

  const minutes = Math.ceil(questions.reduce((sum, q) => sum + MINUTES[q.kind], 0));
  return { questions, minutes, refused, skipped: ordered.slice(MAX_REQUIREMENT_QUESTIONS) };
}

/* ---------- Consent and timing ---------- */

export type ScreenMode = 'browser' | 'phone';

export interface ScreenConsent {
  /** Told it is an AI and agreed to talk to it. */
  aiDisclosure: boolean;
  /** Agreed to the call being recorded and transcribed. */
  recording: boolean;
  /** For phone mode: asked for an AI voice call to this number, at the time they chose. */
  phoneCall?: { number: string; at: string; timeZone: string };
}

export type ScreenState =
  | 'invited'
  | 'booked'
  | 'completed'
  | 'declined'
  | 'asked-for-person'
  | 'expired'
  | 'missed';

export const STATE_LABEL: Record<ScreenState, string> = {
  invited: 'Invited',
  booked: 'Booked',
  completed: 'Done',
  declined: 'Declined',
  'asked-for-person': 'Wants a person',
  expired: 'Expired',
  missed: 'Missed the call',
};

/** An invite lasts this long before it expires. */
export const INVITE_DAYS = 5;
/** Phone calls only between these local hours. */
export const CALL_HOURS = { from: 8, to: 20 };
/** A booked call may start this many minutes either side of the time. */
export const CALL_WINDOW_MIN = 15;

const localHour = (at: Date, timeZone: string) =>
  Number(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at),
  );

/** Why a requested call time is not allowed, or null when it is. */
export function callTimeProblem(at: string, timeZone: string, now: Date): string | null {
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) return 'Choose a time.';
  if (when.getTime() < now.getTime()) return 'Choose a time in the future.';
  const h = localHour(when, timeZone);
  if (h < CALL_HOURS.from || h >= CALL_HOURS.to)
    return 'Choose a time between 8:00 AM and 8:00 PM your time.';
  return null;
}

/** Why the AI may not start the screen now, or null when it may. */
export function startProblem(
  invite: { state: ScreenState; sentAt: string; mode: ScreenMode; consent?: ScreenConsent },
  now: Date,
): string | null {
  if (!['invited', 'booked'].includes(invite.state))
    return `The screen is ${STATE_LABEL[invite.state].toLowerCase()}.`;
  if (now.getTime() > Date.parse(invite.sentAt) + INVITE_DAYS * 86_400_000)
    return 'The invite has expired.';
  const c = invite.consent;
  if (!c?.aiDisclosure) return 'The candidate has not agreed to talk to an AI.';
  if (!c.recording) return 'The candidate has not agreed to recording.';
  if (invite.mode === 'phone') {
    if (!c.phoneCall) return 'The candidate has not asked for a call.';
    const gap = Math.abs(now.getTime() - Date.parse(c.phoneCall.at));
    if (gap > CALL_WINDOW_MIN * 60_000) return 'It is not the time the candidate chose.';
    const h = localHour(now, c.phoneCall.timeZone);
    if (h < CALL_HOURS.from || h >= CALL_HOURS.to)
      return 'Outside calling hours for the candidate.';
  }
  return null;
}

/* ---------- Summary ---------- */

export interface Turn {
  speaker: 'ai' | 'candidate';
  questionId: string;
  text: string;
  /** Seconds from the start of the call. */
  at: number;
}

export type EndReason = 'completed' | 'stopped' | 'asked-for-person' | 'dropped';

export type Coverage = 'full' | 'short' | 'none';

export const COVERAGE_LABEL: Record<Coverage, string> = {
  full: 'Answered',
  short: 'Short answer',
  none: 'Not covered',
};

/** Fewer words than this counts as a short answer. Says how much was said, not how good it was. */
export const SHORT_ANSWER_WORDS = 25;
const QUOTE_CHARS = 240;

const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

function quote(t: string): string {
  const clean = t.replace(/\s+/g, ' ').trim();
  return clean.length <= QUOTE_CHARS ? clean : `${clean.slice(0, QUOTE_CHARS - 1).trimEnd()}…`;
}

export interface ScreenSummary {
  requirements: {
    requirementId: string;
    mustHave: boolean;
    coverage: Coverage;
    quotes: string[];
    /** Seconds into the call, so the recruiter can jump to it. */
    at?: number;
  }[];
  custom: { prompt: string; answer: string | null }[];
  facts: { key: FactKey; answer: string | null }[];
  candidateQuestions: string[];
  durationSec: number;
  ended: EndReason;
  /** True when the candidate asked for a person or stopped: a recruiter should call them. */
  needsPerson: boolean;
  /** Must-haves with no answer, so the recruiter knows what to ask. */
  gaps: string[];
}

/**
 * What the candidate said, grouped by question. It shows quotes and how much was said for each
 * requirement; there is deliberately no overall score, ranking or recommendation.
 */
export function summarize(
  script: readonly ScreenQuestion[],
  turns: readonly Turn[],
  ended: EndReason,
  requirementNames: Readonly<Record<string, string>> = {},
): ScreenSummary {
  const said = (qid: string) =>
    turns.filter((t) => t.speaker === 'candidate' && t.questionId === qid);
  const joined = (qid: string) => {
    const s = said(qid)
      .map((t) => t.text.trim())
      .filter(Boolean);
    return s.length ? s.join(' ') : null;
  };

  const requirements = script
    .filter((q) => q.kind === 'requirement')
    .map((q) => {
      const answers = said(q.id).filter((t) => t.text.trim());
      const count = answers.reduce((n, t) => n + words(t.text), 0);
      const coverage: Coverage =
        count === 0 ? 'none' : count < SHORT_ANSWER_WORDS ? 'short' : 'full';
      return {
        requirementId: q.requirementId!,
        mustHave: Boolean(q.mustHave),
        coverage,
        quotes: answers.slice(0, 2).map((t) => quote(t.text)),
        at: answers[0]?.at,
      };
    });

  const last = turns.reduce((m, t) => Math.max(m, t.at), 0);
  return {
    requirements,
    custom: script
      .filter((q) => q.kind === 'custom')
      .map((q) => ({ prompt: q.prompt, answer: joined(q.id) })),
    facts: script
      .filter((q) => q.kind === 'fact')
      .map((q) => ({ key: q.fact!, answer: joined(q.id) })),
    candidateQuestions: said('candidate-questions')
      .map((t) => quote(t.text))
      .filter(Boolean),
    durationSec: Math.round(last),
    ended,
    needsPerson: ended === 'asked-for-person' || ended === 'stopped',
    gaps: requirements
      .filter((r) => r.mustHave && r.coverage === 'none')
      .map((r) => requirementNames[r.requirementId] ?? r.requirementId),
  };
}

/** "9 min 5 s" */
export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}

/** What a recruiter may do next. Every one is a person's decision. */
export type RecruiterDecision = 'interview' | 'call-myself' | 'not-now';

export const DECISION_LABEL: Record<RecruiterDecision, string> = {
  interview: 'Move to interview',
  'call-myself': 'Call them myself',
  'not-now': 'Not now',
};

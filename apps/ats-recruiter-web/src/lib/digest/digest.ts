/**
 * Morning digest: one short briefing per recruiter, sent at a time they choose, listing only what
 * needs them today. Content and timing are pure and unit-tested (test/digest.test.ts); delivery
 * goes through the notification service once a mail provider is connected.
 */

export interface DigestSettings {
  on: boolean;
  /** Local send time, "HH:MM", 24-hour. */
  time: string;
  weekdaysOnly: boolean;
  /** IANA time zone of the recruiter. */
  timeZone: string;
}

export const DEFAULT_DIGEST: DigestSettings = {
  on: true,
  time: '08:00',
  weekdaysOnly: true,
  timeZone: 'America/Toronto',
};

/** Send times offered in settings: every half hour from 6:00 to 10:00. */
export const DIGEST_TIMES: readonly string[] = Array.from({ length: 9 }, (_, i) => {
  const minutes = 6 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

/** "08:00" -> "8:00 AM". */
export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const suffix = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

export type ReplyLabel = 'interested' | 'question' | 'not-now' | 'opt-out';

export interface DigestInputs {
  interviewsToday: { candidate: string; client: string; time: string }[];
  replies: { name: string; job: string; label: ReplyLabel }[];
  /** Submittals the client has not answered. */
  submittalsWaiting: { candidate: string; client: string; days: number }[];
  /** Open orders with nobody shortlisted yet. */
  ordersWithoutShortlist: { job: string; client: string; openDays: number }[];
  /** Trust flags opened since the last digest and not yet reviewed. */
  trustFlags: number;
  /** Proposals from AI Employees waiting in the Review queue. */
  reviewWaiting: number;
}

export interface DigestSection {
  id: 'interviews' | 'replies' | 'submittals' | 'orders' | 'trust' | 'review';
  title: string;
  items: string[];
  /** App path the section links to. */
  href: string;
}

export interface Digest {
  subject: string;
  greeting: string;
  sections: DigestSection[];
  /** True when nothing needs the recruiter; the digest then says so in one line. */
  empty: boolean;
}

/** A submittal counts as waiting on the client after this many days without an answer. */
export const CLIENT_WAIT_DAYS = 3;
/** Most items listed per section; the rest are counted. */
export const MAX_ITEMS = 5;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const REPLY_WORD: Record<ReplyLabel, string> = {
  interested: 'is interested',
  question: 'asked a question',
  'not-now': 'said not now',
  'opt-out': 'asked not to be contacted',
};

function capped(items: string[]): string[] {
  if (items.length <= MAX_ITEMS) return items;
  return [...items.slice(0, MAX_ITEMS), `and ${items.length - MAX_ITEMS} more`];
}

/**
 * Builds the digest in order of urgency: today's interviews, replies, clients who have not
 * answered, orders with no shortlist, trust flags, then the Review queue. Empty sections are left
 * out. Opt-outs are listed so the recruiter can see the stop was recorded, never to follow up.
 */
export function buildDigest(inputs: DigestInputs, firstName: string): Digest {
  const sections: DigestSection[] = [];

  if (inputs.interviewsToday.length) {
    const sorted = [...inputs.interviewsToday].sort((a, b) => a.time.localeCompare(b.time));
    sections.push({
      id: 'interviews',
      title: `${plural(sorted.length, 'interview')} today`,
      items: capped(sorted.map((i) => `${formatTime(i.time)} ${i.candidate} with ${i.client}`)),
      href: '/recruiter/interviews',
    });
  }

  if (inputs.replies.length) {
    const order: ReplyLabel[] = ['interested', 'question', 'not-now', 'opt-out'];
    const sorted = [...inputs.replies].sort(
      (a, b) => order.indexOf(a.label) - order.indexOf(b.label),
    );
    sections.push({
      id: 'replies',
      title: `${plural(sorted.length, 'new reply', 'new replies')}`,
      items: capped(sorted.map((r) => `${r.name} ${REPLY_WORD[r.label]} (${r.job})`)),
      href: '/recruiter/inbox',
    });
  }

  const waiting = inputs.submittalsWaiting
    .filter((s) => s.days >= CLIENT_WAIT_DAYS)
    .sort((a, b) => b.days - a.days);
  if (waiting.length) {
    sections.push({
      id: 'submittals',
      title: `${plural(waiting.length, 'submittal')} waiting on clients`,
      items: capped(waiting.map((s) => `${s.candidate} at ${s.client}, ${plural(s.days, 'day')}`)),
      href: '/recruiter/submittals',
    });
  }

  if (inputs.ordersWithoutShortlist.length) {
    const sorted = [...inputs.ordersWithoutShortlist].sort((a, b) => b.openDays - a.openDays);
    sections.push({
      id: 'orders',
      title: `${plural(sorted.length, 'order')} with no shortlist`,
      items: capped(
        sorted.map((o) => `${o.job} for ${o.client}, open ${plural(o.openDays, 'day')}`),
      ),
      href: '/recruiter/jobs',
    });
  }

  if (inputs.trustFlags > 0) {
    sections.push({
      id: 'trust',
      title: `${plural(inputs.trustFlags, 'trust flag')} to review`,
      items: [],
      href: '/recruiter/trust',
    });
  }

  if (inputs.reviewWaiting > 0) {
    sections.push({
      id: 'review',
      title: `${plural(inputs.reviewWaiting, 'draft')} from your AI Employees to approve`,
      items: [],
      href: '/recruiter/review',
    });
  }

  const empty = sections.length === 0;
  const lead = sections[0]?.title;
  return {
    subject: empty
      ? 'Nothing needs you this morning'
      : `Today: ${lead}${sections.length > 1 ? ` and ${plural(sections.length - 1, 'more thing')}` : ''}`,
    greeting: empty
      ? `Good morning ${firstName}. Nothing needs you right now.`
      : `Good morning ${firstName}. Here is what needs you today.`,
    sections,
    empty,
  };
}

/** Plain-text body for email, with absolute links to each section. */
export function digestText(digest: Digest, appOrigin: string): string {
  const lines = [digest.greeting, ''];
  for (const s of digest.sections) {
    lines.push(s.title);
    for (const item of s.items) lines.push(`  - ${item}`);
    lines.push(`  ${appOrigin}${s.href}`, '');
  }
  lines.push('Change the time or turn this off in AI Employees > Morning digest.');
  return lines.join('\n');
}

interface LocalParts {
  day: string;
  weekday: number;
  minutes: number;
}

function localParts(at: Date, timeZone: string): LocalParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: weekdays.indexOf(parts.weekday!),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/**
 * Whether a scheduler tick at `now` should send today's digest: switched on, a sending day, at or
 * after the chosen local time, and not already sent today (`lastSentDay` is the local
 * "YYYY-MM-DD" of the last send). Safe to call every few minutes.
 */
export function isDue(settings: DigestSettings, now: Date, lastSentDay?: string): boolean {
  if (!settings.on) return false;
  const local = localParts(now, settings.timeZone);
  if (settings.weekdaysOnly && (local.weekday === 0 || local.weekday === 6)) return false;
  if (lastSentDay === local.day) return false;
  return local.minutes >= toMinutes(settings.time);
}

/** "Tomorrow at 8:00 AM", "Today at 8:00 AM" or "Monday at 8:00 AM"; null when switched off. */
export function nextSendLabel(
  settings: DigestSettings,
  now: Date,
  lastSentDay?: string,
): string | null {
  if (!settings.on) return null;
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const at = formatTime(settings.time);
  for (let offset = 0; offset < 8; offset++) {
    const probe = new Date(now.getTime() + offset * 86_400_000);
    const local = localParts(probe, settings.timeZone);
    if (settings.weekdaysOnly && (local.weekday === 0 || local.weekday === 6)) continue;
    if (offset === 0 && (lastSentDay === local.day || local.minutes >= toMinutes(settings.time)))
      continue;
    if (offset === 0) return `Today at ${at}`;
    if (offset === 1) return `Tomorrow at ${at}`;
    return `${names[local.weekday]} at ${at}`;
  }
  return null;
}

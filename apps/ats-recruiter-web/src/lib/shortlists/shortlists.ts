/**
 * Client shortlist links, recruiter side (IATS-239, IATS-271). Pure helpers: no value imports, so
 * node --test loads this file directly.
 */

import type { CandidateNameDisplay, ShortlistLink } from '@jobocate/api-sdk';

import { safeZone } from '../dates/zone.ts';
import { zonedToIso } from '../interviews/interviews.ts';
import { canChase } from '../submittals/chase.ts';

export type ShortlistRecord = {
  id: string;
  candidateProfileId: string;
  jobId: string;
  clientId?: string | null;
  status: string;
  billRate?: number | null;
};
export type Names = {
  candidates: ReadonlyMap<string, string>;
  jobs: ReadonlyMap<string, string>;
  clients: ReadonlyMap<string, string>;
};
export type ShortlistGroup = {
  key: string;
  jobId: string;
  clientId: string;
  jobTitle: string;
  clientName: string;
  /** IATS-271: the client's own setting; the service applies it, this only explains it. */
  nameDisplay?: CandidateNameDisplay;
  /** People saved on the client's account, primary contact first. */
  contacts?: { name: string; email: string | null }[];
  people: {
    submittalId: string;
    candidateId: string;
    name: string;
    billRate?: number | null;
    /** A trust flag: a person checks before anything about them is written. */
    held?: boolean;
    /** From the recruiter's approved call note, for them to add if the client may read it. */
    availability?: string | null;
    /** Starting text for the summary box. */ summary: string;
  }[];
};
export type LinkSummary = ShortlistLink;

const WITH_CLIENT = new Set(['CLIENT_REVIEWING', 'INTERVIEW', 'OFFER']);
const MAX_PEOPLE = 25;
/** The service refuses a longer summary. */
export const MAX_SUMMARY = 500;

/** People with a client, grouped by order and client: one shortlist link each. */
export function shortlistGroups(rows: readonly ShortlistRecord[], names: Names): ShortlistGroup[] {
  const groups = new Map<string, ShortlistGroup>();
  for (const r of rows) {
    if (!r.clientId || !WITH_CLIENT.has(r.status)) continue;
    const key = `${r.jobId}:${r.clientId}`;
    const g = groups.get(key) ?? {
      key,
      jobId: r.jobId,
      clientId: r.clientId,
      jobTitle: names.jobs.get(r.jobId) ?? 'Job',
      clientName: names.clients.get(r.clientId) ?? 'Client',
      people: [],
    };
    const name = names.candidates.get(r.candidateProfileId);
    // A person whose name could not be looked up is left out rather than shared as "unknown".
    if (name && g.people.length < MAX_PEOPLE) {
      g.people.push({
        submittalId: r.id,
        candidateId: r.candidateProfileId,
        name,
        billRate: r.billRate,
        summary: r.billRate ? `Rate: $${r.billRate}/hr.` : '',
      });
    }
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.people.length > 0);
}

/** The saved address for the name in the box. A name nobody saved gets no address. */
export function contactEmail(g: ShortlistGroup, name: string): string | undefined {
  const same = (g.contacts ?? []).filter(
    (c) => c.name.toLowerCase() === name.trim().toLowerCase() && c.email,
  );
  return same.length === 1 ? same[0]!.email! : undefined;
}

export function shortlistUrl(portalBase: string, token: string): string {
  return `${portalBase.replace(/\/$/, '')}/shortlist/${encodeURIComponent(token)}`;
}

/** "Wednesday 23 December", in the zone the date was chosen in (UTC on older links). */
export const replyDay = (iso: string, zone?: string | null) =>
  new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: safeZone(zone),
  });

/** "end of Wednesday 23 December (EST)", as the client reads it on their link. */
export function replyDayWithZone(iso: string, zone?: string | null): string {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone: safeZone(zone), timeZoneName: 'short' })
      .formatToParts(new Date(iso))
      .find((p) => p.type === 'timeZoneName')?.value ?? 'UTC';
  return `end of ${replyDay(iso, zone)} (${name})`;
}

const DAY = 86_400_000;
const isWeekday = (t: number) => ![0, 6].includes(new Date(t).getUTCDay());

/** The date two weekdays from now, YYYY-MM-DD in UTC: the service's own default. */
export function defaultReplyBy(now: Date): string {
  let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let n = 0; n < 2; ) {
    t += DAY;
    if (isWeekday(t)) n++;
  }
  return new Date(t).toISOString().slice(0, 10);
}

/** A chosen day runs to its end where the recruiter is (their browser's time zone). */
export function replyByInstant(date: string, zone: string): string | undefined {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))
    ? zonedToIso(date, '23:59', safeZone(zone))
    : undefined;
}

const list = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * A reminder the recruiter checks and sends from their own mail app. Only a hash of the link is
 * kept, so it points at the earlier email instead of carrying the link. Names are as the client
 * sees them (initials included).
 */
export function reminderMail(l: LinkSummary, jobTitle: string): { subject: string; body: string } {
  const first = l.contactName.trim().split(/\s+/)[0];
  const known = l.waitingNames.slice(0, 10);
  const more = l.waiting - known.length;
  const who = list(more > 0 ? [...known, `${more} more`] : known) || `${l.waiting} people`;
  const verb = l.waiting === 1 ? 'is' : 'are';
  return {
    subject: `Reminder: ${jobTitle} shortlist`,
    body:
      `Hi ${first},\n\n` +
      `A reminder about the shortlist for ${jobTitle} I sent you on ${replyDay(l.createdAt, l.replyByZone)}. ` +
      `${who} ${verb} still waiting for your answer. I asked for a reply by ${replyDayWithZone(l.replyBy, l.replyByZone)}.\n\n` +
      'Use the link in my earlier email: for each person you can ask for an interview, pass, or ask me a question. ' +
      'If the link is lost, tell me and I will send a new one.\n\nThanks',
  };
}

/**
 * A reminder or chase is offered only for an open link that is past its reply-by date, and never
 * while a reply, call or recorded decision on it is waiting on you (see canChase).
 */
export const linkChaseDue = (l: LinkSummary) => l.open && l.quiet && canChase(l);

/** One line on where a link stands, quiet clients first in the wording. */
export function linkState(l: LinkSummary): { text: string; tone: 'warning' | 'muted' | 'ok' } {
  if (!l.open) return { text: 'Closed', tone: 'muted' };
  const due = replyDay(l.replyBy, l.replyByZone);
  if (!canChase(l)) {
    return {
      text: 'A reply or decision is waiting on you. No reminder until it is dealt with.',
      tone: 'muted',
    };
  }
  if (linkChaseDue(l)) {
    const reminded = l.lastRemindedAt
      ? ` Reminded ${replyDay(l.lastRemindedAt, l.replyByZone)}.`
      : '';
    return {
      text:
        (l.firstViewedAt
          ? `Opened, no answer by ${due}: ${l.waiting} still waiting. Chase ${l.contactName}.`
          : `Not opened, and the answer was due ${due}. Chase ${l.contactName}.`) + reminded,
      tone: 'warning',
    };
  }
  if (l.waiting === 0) return { text: 'All answered', tone: 'ok' };
  return {
    text: `${l.firstViewedAt ? `Opened, ${l.waiting} waiting` : 'Sent, not opened yet'}. Reply by ${due}`,
    tone: 'muted',
  };
}

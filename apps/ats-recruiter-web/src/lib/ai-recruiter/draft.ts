/**
 * What the AI Recruiter writes. Every sentence comes from the resume, the order or a question: it
 * is assembled, not generated, so it cannot claim something the resume does not show. It prepares;
 * a person adds, sends and decides. Pure and unit-tested (test/ai-recruiter.test.ts).
 */
import { MAX_SUMMARY } from '../shortlists/shortlists.ts';
import type { AiArtifact } from '@jobocate/api-sdk';

import { callNoteViews } from '../calls/call-notes.ts';
import type { FitResult } from '../vault/vault.ts';

export type Order = { title: string; place: string; skills: string[]; minYears: number | null };

const list = (xs: readonly string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** The service answers in lower case; write skills the way the order does. */
const asWritten = (skills: readonly string[], lower: readonly string[]) => {
  const keys = new Set(lower.map((s) => s.toLowerCase()));
  return skills.filter((s) => keys.has(s.trim().toLowerCase()));
};

export const shown = (o: Order, f: FitResult) =>
  asWritten(
    o.skills,
    f.matched.filter((m) => m.required).map((m) => m.skill),
  );
export const notShown = (o: Order, f: FitResult) => asWritten(o.skills, f.missingRequired);

/** A trust flag needs a person first, so nothing is written for anyone outside to read. */
export const held = (f: FitResult) => f.trustLevel === 'HIGH' || f.trustLevel === 'MEDIUM';

const CONTACT =
  /@|https?:|www\.|\b(linkedin|github)\.com|(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/i;

/**
 * Resume bullets that show a must-have, each once. Lists of skills are left out (they prove nothing
 * more than the count does), and so is any line with a phone number, email or web address.
 */
export function quotes(f: FitResult): string[] {
  const bullets = f.matched
    .filter((m) => m.required)
    .map((m) => m.evidence?.trim() ?? '')
    .filter((e) => /^[-*•–]/.test(e) && !CONTACT.test(e))
    .map((e) => e.replace(/^[-*•–\s]+/, ''));
  return [...new Set(bullets)];
}

/** Starting text for the client's shortlist. The recruiter edits it before anyone reads it. */
export function clientNote(o: Order, f: FitResult, billRate?: number | null): string {
  const rate = billRate ? `Rate: $${billRate}/hr.` : '';
  if (held(f)) return rate;
  const have = shown(o, f);
  const missing = notShown(o, f);
  const years = f.years === 'MET' && o.minYears ? `${o.minYears}+ years of experience` : '';
  const facts = [...have, ...(years ? [years] : [])];
  const tail = missing.length ? `Not mentioned in the resume: ${list(missing)}.` : '';
  const join = (parts: string[]) => parts.filter(Boolean).join('\n');
  const head = [rate, facts.length ? `Resume shows ${list(facts)}.` : ''];
  const used: string[] = [];
  for (const q of quotes(f).slice(0, 2)) {
    if (join([...head, ...used, `“${q}”`, tail]).length <= MAX_SUMMARY) used.push(`“${q}”`);
  }
  const note = join([...head, ...used, tail]);
  // Very long skill lists: the rate alone beats a sentence cut in half.
  return note.length <= MAX_SUMMARY ? note : rate;
}

/** What the resume cannot answer. Pay, dates and permission are asked, never guessed. */
export function callQuestions(o: Order, f: FitResult): string[] {
  const missing = notShown(o, f);
  return [
    ...(missing.length ? [`Have you worked with ${list(missing)}? Where, and for how long?`] : []),
    ...(o.minYears && f.years !== 'MET'
      ? [`How many years have you done this kind of work? The role asks for ${o.minYears}.`]
      : []),
    'What rate are you looking for, and when could you start?',
    'May we put you forward for this role?',
  ];
}

const first = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/**
 * Why a model's rewrite of a client note cannot be used, or null when it can. The model may change
 * the wording, never a number: a rate or a year it made up would reach the client as fact.
 */
export function rewriteProblem(before: string, after: string): string | null {
  const numbers = (s: string) => s.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const known = new Set(numbers(before));
  const kept = new Set(numbers(after));
  if (!after.trim()) return 'The AI returned nothing, so your text was kept.';
  if (after.length > MAX_SUMMARY) return 'The AI wrote too much, so your text was kept.';
  if ([...kept].some((n) => !known.has(n)) || [...known].some((n) => !kept.has(n)))
    return 'The AI changed or dropped a number, so your text was kept.';
  return null;
}

/** A first message. It never names the client and always says how to opt out. */
export function outreach(o: Order, f: FitResult): { subject: string; body: string } {
  const have = shown(o, f).slice(0, 3);
  return {
    subject: `${o.title}: would you like to talk?`,
    body: [
      `Hi ${first(f.fullName)},`,
      `I am recruiting for a ${o.title} role${o.place ? ` (${o.place})` : ''}.${have.length ? ` Your resume mentions ${list(have)}, so I thought of you.` : ''}`,
      `If you are interested, it would help to know:\n${callQuestions(o, f)
        .map((q) => `- ${q}`)
        .join('\n')}`,
      'If you would rather not hear from me about roles, just reply and say so.',
    ].join('\n\n'),
  };
}

/** The question itself, without the advice to the recruiter that follows it. Null when there is none. */
export function clientQuestion(ask: string): string | null {
  const end = ask.indexOf('?');
  return end < 0 ? null : ask.slice(0, end + 1);
}

/**
 * What the newest approved call note for this job says about availability. Offered to the recruiter
 * beside the client text, never put in it: a call can hold things a client must not read.
 * A line that mentions health, family or another personal reason is left out, dates included.
 */
// shortcut: English words only. The recruiter still reads the lines before adding them.
const PERSONAL =
  /\b(ill(ness)?|sick|health|medical|doctor|hospital|surger\w*|operation|recover\w*|treatment|therap\w*|dialysis|cancer|injur\w*|disab\w*|mental|pregnan\w*|matern\w*|patern\w*|parental|mat leave|pat leave|baby|child\w*|kids?|sons?|daughters?|school|mum|mom|mother|dad|father|parents?|wife|husband|spouse|partner|family|care ?giv\w*|bereave\w*|funeral|divorc\w*|religi\w*|church|mosque|ramadan|sabbath|visa|court)\b/i;

export function spokenAvailability(artifacts: readonly AiArtifact[], jobId: string): string | null {
  const forJob = artifacts.filter((a) => a.relatedJobId === jobId);
  const note = callNoteViews(forJob).find((n) => n.state === 'approved');
  const section = note?.text.match(/^Availability:\s*\n((?:- .*(?:\n|$))+)/m)?.[1];
  return section
    ? section
        .trim()
        .split('\n')
        .map((l) => l.replace(/^- /, '').trim())
        .filter((l) => !PERSONAL.test(l))
        .join(' ') || null
    : null;
}

export function orderQuestions(
  title: string,
  asks: readonly string[],
  contact?: string,
): { subject: string; body: string } {
  return {
    subject: `${title}: ${asks.length === 1 ? 'one question' : `${asks.length} questions`}`,
    body: `Hi${contact ? ` ${first(contact)}` : ''},\n\nTo find the right people for ${title}, I need to know:\n${asks.map((a) => `- ${a}`).join('\n')}`,
  };
}

export function chase(
  s: { candidate: string; job: string },
  contact?: string,
): { subject: string; body: string } {
  return {
    subject: `${s.candidate} for ${s.job}`,
    body: `Hi${contact ? ` ${first(contact)}` : ''},\n\nHave you had a chance to look at ${s.candidate} for ${s.job}? Interview, pass, or a question is all I need. You can answer on the shortlist link I sent, or just reply here.`,
  };
}

/** Asks for a call after several passes without a reason. Blames nobody and threatens nothing. */
export function debrief(title: string, contact?: string): { subject: string; body: string } {
  return {
    subject: `${title}: 15 minutes this week?`,
    body: `Hi${contact ? ` ${first(contact)}` : ''},\n\nYou have seen a few people for ${title} and none has been right yet. Could we talk for 15 minutes this week? I would like to hear what has been missing, so the next person I send is closer.\n\nWhat time suits you?`,
  };
}

/** Worth a call: the resume shows at least half the must-haves, and they were never on this order. */
export function worthACall(
  o: Order,
  results: readonly FitResult[],
  onOrder: ReadonlySet<string>,
): FitResult[] {
  return results.filter(
    (f) => !onOrder.has(f.candidateProfileId) && shown(o, f).length * 2 >= o.skills.length,
  );
}

/**
 * The candidate workbench: one search box with Boolean words and forgiving name spelling, and
 * rows that say what each person is already on. Pure, tested in test/candidate-workbench.test.ts.
 */
import { STAGE_LABEL, stageOf, type Stage } from '../pipeline/summary.ts';

export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Every group must match; any term inside a group counts. */
export interface ParsedQuery {
  groups: string[][];
  not: string[];
  /** Operators or a phrase were used, so spelling is taken as typed. */
  strict: boolean;
}

/**
 * Words are ANDed. `OR` (or a comma-free `|`) joins alternatives, `NOT word` or `-word` leaves
 * people out, and quotes keep a phrase together. Lower-case "or" and "not" are ordinary words.
 */
export function parseQuery(raw: string): ParsedQuery {
  const tokens = raw.match(/-?"[^"]*"|\S+/g) ?? [];
  const groups: string[][] = [];
  const not: string[] = [];
  let join = false;
  let negate = false;
  let strict = false;
  for (const t of tokens) {
    if (t === 'AND') {
      strict = true;
      continue;
    }
    if (t === 'OR' || t === '|') {
      strict = true;
      join = groups.length > 0;
      continue;
    }
    if (t === 'NOT') {
      strict = true;
      negate = true;
      continue;
    }
    const minus = t.length > 1 && t.startsWith('-');
    if (minus || t.includes('"')) strict = true;
    const term = fold(
      (minus ? t.slice(1) : t)
        .replace(/^"|"$/g, '')
        .replace(/[(),]+/g, ' ')
        .trim(),
    );
    if (!term) continue;
    if (minus || negate) not.push(term);
    else if (join) groups[groups.length - 1]!.push(term);
    else groups.push([term]);
    join = false;
    negate = false;
  }
  return { groups, not, strict };
}

/** Edits between two words, giving up once past `max`. Swapped neighbours count as one. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, before[j - 2]! + 1);
      }
      row.push(d);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length]!;
}

const nameWords = (name: string) =>
  fold(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** A near miss on one of the person's names: one slip from 4 letters, two from 8. */
export function closeToName(term: string, name: string): boolean {
  const t = term.replace(/[^\p{L}\p{N}]/gu, '');
  if (t.length < 4) return false;
  const max = t.length >= 8 ? 2 : 1;
  const words = nameWords(name);
  // "Smith-Jones", "Smith Jones" and "smithjones" are the same person.
  const pairs = words.slice(1).map((w, i) => words[i]! + w);
  return [...words, ...pairs, words.join('')].some(
    (w) => w.length > 0 && editDistance(t, w, max) <= max,
  );
}

export interface OpenOrder {
  applicationId: string;
  jobId: string;
  title: string;
  stage: Stage;
}

export interface Person {
  id: string;
  fullName: string;
  email: string;
  headline: string | null;
  city: string | null;
  /** Null when the service did not say. */
  resume: 'read' | 'reading' | 'unreadable' | 'none' | null;
  /** Orders they are in play on. Null when applications could not be loaded. */
  orders: OpenOrder[] | null;
}

/** Why a person is in the results. */
export type MatchKind = 'all' | 'profile' | 'resume' | 'spelling';

export interface Hit {
  person: Person;
  why: MatchKind;
}

const RANK: Record<MatchKind, number> = { all: 0, profile: 0, resume: 1, spelling: 2 };

/**
 * Exact matches on name, headline, email or city first, then people whose resume has the missing
 * words (`resumeTerms`: person id to the words candidate-service found), then names that are
 * nearly what was typed. Boolean searches never guess at spelling.
 */
export function searchPeople(
  people: readonly Person[],
  query: string,
  resumeTerms: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): Hit[] {
  const { groups, not, strict } = parseQuery(query);
  const byName = (a: Hit, b: Hit) => fold(a.person.fullName).localeCompare(fold(b.person.fullName));
  const hits: (Hit & { name: number })[] = [];
  for (const person of people) {
    const name = fold(person.fullName);
    const text = [
      name,
      fold(person.headline ?? ''),
      fold(person.email),
      fold(person.city ?? ''),
    ].join(' \n ');
    const inResume = resumeTerms.get(person.id);
    if (not.some((n) => text.includes(n) || inResume?.has(n))) continue;
    if (groups.length === 0) {
      hits.push({ person, why: 'all', name: 0 });
      continue;
    }
    const exact = groups.every((g) => g.some((t) => text.includes(t)));
    const inName = groups.every((g) => g.some((t) => name.includes(t)));
    if (exact) hits.push({ person, why: 'profile', name: inName ? 0 : 1 });
    else if (groups.every((g) => g.some((t) => text.includes(t) || inResume?.has(t)))) {
      hits.push({ person, why: 'resume', name: 1 });
    } else if (
      !strict &&
      groups.every((g) => g.some((t) => name.includes(t) || closeToName(t, person.fullName)))
    ) {
      hits.push({ person, why: 'spelling', name: 1 });
    }
  }
  return hits
    .sort((a, b) => RANK[a.why] - RANK[b.why] || a.name - b.name || byName(a, b))
    .map(({ person, why }) => ({ person, why }));
}

export const orderText = (o: OpenOrder) => `${STAGE_LABEL[o.stage]}, ${o.title}`;

interface AppRow {
  id: string;
  jobId: string;
  candidateProfileId: string;
  status: string;
}

/** Joins the list, summaries, applications and job titles into one row per person. */
export function buildPeople(
  list: readonly { id: string; fullName: string; email: string; headline?: string | null }[],
  summaries:
    | readonly {
        id: string;
        city: string | null;
        resumeId: string | null;
        parserStatus: string | null;
      }[]
    | null,
  apps: readonly AppRow[] | null,
  titles: ReadonlyMap<string, string>,
): Person[] {
  const extra = new Map(summaries?.map((s) => [s.id, s]));
  const orders = new Map<string, OpenOrder[]>();
  for (const a of apps ?? []) {
    const stage = stageOf(a.status);
    const title = titles.get(a.jobId);
    // Rejected and withdrawn people, and orders that are no longer open, are not "in play".
    if (!stage || !title) continue;
    const row = { applicationId: a.id, jobId: a.jobId, title, stage };
    orders.set(a.candidateProfileId, [...(orders.get(a.candidateProfileId) ?? []), row]);
  }
  return list.map((c) => {
    const s = extra.get(c.id);
    return {
      id: c.id,
      fullName: c.fullName,
      email: c.email,
      headline: c.headline?.trim() || null,
      city: s?.city?.trim() || null,
      resume: !s ? null : !s.resumeId ? 'none' : resumeState(s.parserStatus),
      orders: apps ? (orders.get(c.id) ?? []) : null,
    };
  });
}

function resumeState(status: string | null): Person['resume'] {
  if (status === 'PARSED' || status === 'SUCCEEDED' || status === 'COMPLETED') return 'read';
  if (status === 'FAILED') return 'unreadable';
  return 'reading';
}

/** Splits text so the searched words can be marked. Longer terms win. */
export function markParts(
  text: string,
  terms: readonly string[],
): { text: string; hit: boolean }[] {
  const clean = [...new Set(terms.filter((t) => t.length > 1))].sort((a, b) => b.length - a.length);
  if (!clean.length) return [{ text, hit: false }];
  const re = new RegExp(
    `(${clean.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'gi',
  );
  return text
    .split(re)
    .map((part, i) => ({ text: part, hit: i % 2 === 1 }))
    .filter((p) => p.text);
}

/** "Added 3 people to Payroll Administrator. 1 was already on it." */
export function bulkAddText(
  title: string,
  kinds: readonly ('added' | 'already' | 'failed')[],
): string {
  const n = (k: string) => kinds.filter((x) => x === k).length;
  const [added, already, failed] = [n('added'), n('already'), n('failed')];
  const people = (c: number) => `${c} ${c === 1 ? 'person' : 'people'}`;
  return [
    added ? `Added ${people(added)} to ${title}.` : `Nobody was added to ${title}.`,
    already ? `${already} ${already === 1 ? 'was' : 'were'} already on it.` : '',
    failed ? `${failed} could not be added. Try again.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

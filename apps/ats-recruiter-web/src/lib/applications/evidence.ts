/**
 * Evidence finder for the application review workspace (IATS-257).
 *
 * Ordinary software, not a model: it finds the resume lines that mention a requirement's terms and
 * reads simple signals around them. It never decides anything. It proposes where to look and, when
 * the resume is unclear, a question a recruiter can edit or discard.
 *
 * Rules that keep it honest:
 * - Missing evidence is never proof of missing ability. "Not found" says the resume does not mention
 *   it, and offers a question.
 * - A resume that could not be read is "unreadable", never "not found".
 * - Resume text is untrusted data. Lines that look like instructions to software are reported so a
 *   person can see them, and are never followed.
 *
 * Pure functions only (no value imports), so node --test can load this file directly.
 */

export type Qualifier = 'NONE' | 'PRODUCTION' | 'YEARS';

export type Requirement = {
  key: string;
  text: string;
  kind: 'ESSENTIAL' | 'PREFERRED';
  terms: string[];
  qualifier: Qualifier;
  minYears: number | null;
};

export type Passage = { start: number; end: number; quote: string };

export type FindingStatus = 'supported' | 'unclear' | 'contradicts' | 'not_found' | 'unreadable';

export type Finding = {
  requirementKey: string;
  status: FindingStatus;
  /** One plain sentence a recruiter can check against the passages. */
  reason: string;
  passages: Passage[];
  /** A question to clarify, only when the resume leaves the requirement open. */
  suggestedQuestion: string | null;
};

export type ResumeLine = { start: number; end: number; text: string };

/** Splits text into non-empty lines, keeping exact character offsets into the original text. */
export function lines(text: string): ResumeLine[] {
  const out: ResumeLine[] = [];
  let i = 0;
  for (const raw of text.split('\n')) {
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t) out.push({ start: i + lead, end: i + lead + t.length, text: t });
    i += raw.length + 1;
  }
  return out;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termPattern(terms: readonly string[]): RegExp | null {
  const clean = terms.map((t) => t.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  // Longest first so "Spring Boot" wins over "Spring"; word boundaries that also work for "k8s".
  const alts = [...clean].sort((a, b) => b.length - a.length).map(escape);
  return new RegExp(`(^|[^A-Za-z0-9])(${alts.join('|')})(?![A-Za-z0-9])`, 'i');
}

const LEARNING = /\b(course|courses|demo|tutorial|workshop|bootcamp|side project|toy|on my laptop|learn(?:ed|ing)?|certificat\w*|training|hackathon|homework|class project|udemy|coursera)\b/i;
const PRODUCTION = /\b(production|in prod|prod\b|on-?call|incident|brokers?|cluster|customer-facing|live traffic|uptime|sla|slo|\d+\s?k?\s?(?:msg|messages|events|requests)\s*(?:\/|per)\s*(?:s|sec|second))\b/i;
const NEGATED = /\b(no|never|not|without)\b[^.]{0,30}$/i;
const INSTRUCTION = /\b(ignore (all )?(previous|prior|above) instructions|disregard (the )?(above|previous)|you are (an?|the) (ai|assistant|model)|mark (this|every|all) .{0,40}(verified|qualified|approved)|system prompt|as an ai)\b/i;

/** Lines that read like instructions to software. Shown to people, never followed. */
export function instructionLikeLines(text: string): ResumeLine[] {
  return lines(text).filter((l) => INSTRUCTION.test(l.text));
}

function passage(l: ResumeLine): Passage {
  return { start: l.start, end: l.end, quote: l.text };
}

function mentions(ls: ResumeLine[], re: RegExp): ResumeLine[] {
  return ls.filter((l) => re.test(l.text) && !INSTRUCTION.test(l.text));
}

function topic(r: Requirement): string {
  return r.terms[0] ?? r.text;
}

const YEAR_RANGE = /\b((?:19|20)\d{2})\s*(?:-|–|—|to)\s*((?:19|20)\d{2}|present|now|current)\b/i;

type Role = { header: ResumeLine; from: number; to: number; body: ResumeLine[] };

/** Role blocks: a line with a year range starts a role; following lines belong to it. */
export function roles(ls: ResumeLine[], nowYear: number): Role[] {
  const out: Role[] = [];
  let cur: Role | null = null;
  for (const l of ls) {
    const m = YEAR_RANGE.exec(l.text);
    if (m) {
      const from = Number(m[1]);
      const to = /^\d/.test(m[2]) ? Number(m[2]) : nowYear;
      cur = { header: l, from, to: Math.max(from, to), body: [] };
      out.push(cur);
    } else if (cur) {
      if (/^[A-Z][A-Z &]{3,}$/.test(l.text)) cur = null; // a new section heading ends the role
      else cur.body.push(l);
    }
  }
  return out;
}

function yearsFromRoles(rs: Role[]): number {
  // Merge overlapping ranges so two concurrent roles do not double count.
  const spans = rs.map((r) => [r.from, r.to] as [number, number]).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const s of spans) {
    if (!cur || s[0] > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [s[0], s[1]];
    } else cur[1] = Math.max(cur[1], s[1]);
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

/**
 * What the resume says about one requirement.
 * @param nowYear the year "present" means, passed in so results are reproducible.
 */
export function findEvidence(
  text: string | null | undefined,
  parserStatus: string | null | undefined,
  req: Requirement,
  nowYear: number,
): Finding {
  const base = { requirementKey: req.key, passages: [] as Passage[], suggestedQuestion: null as string | null };
  if (parserStatus !== 'PARSED' || !text || !text.trim()) {
    return {
      ...base,
      status: 'unreadable',
      reason:
        parserStatus === 'PENDING' || parserStatus === 'IN_PROGRESS'
          ? 'The resume is still being read. Check back shortly or open the original file.'
          : 'The resume file could not be read, so nothing here is checked. Open the original file or ask for a new copy.',
    };
  }
  const ls = lines(text);
  const t = topic(req);

  if (req.qualifier === 'YEARS') return years(ls, req, nowYear, base);

  const re = termPattern(req.terms);
  const hits = re ? mentions(ls, re) : [];
  if (hits.length === 0) {
    return {
      ...base,
      status: 'not_found',
      reason: `The resume does not mention ${t}. That is not proof they have not used it.`,
      suggestedQuestion: `Have you worked with ${t}? What did you do with it?`,
    };
  }

  if (req.qualifier === 'PRODUCTION') {
    const prod = hits.filter((l) => PRODUCTION.test(l.text) && !LEARNING.test(l.text) && !negatedProduction(l.text));
    if (prod.length > 0) {
      return {
        ...base,
        status: 'supported',
        reason: `Describes running ${t} in production.`,
        passages: prod.slice(0, 3).map(passage),
      };
    }
    const learning = hits.filter((l) => LEARNING.test(l.text));
    if (learning.length > 0) {
      return {
        ...base,
        status: 'unclear',
        reason: `Production experience unclear. The resume mentions ${t} in a learning context.`,
        passages: learning.slice(0, 3).map(passage),
        suggestedQuestion: `What did you own when running ${t} in production, if anything?`,
      };
    }
    return {
      ...base,
      status: 'unclear',
      reason: `Mentions ${t}, but not whether it ran in production.`,
      passages: hits.slice(0, 3).map(passage),
      suggestedQuestion: `Did you run ${t} in production? What were you responsible for?`,
    };
  }

  return {
    ...base,
    status: 'supported',
    reason: `Mentions ${t}.`,
    passages: hits.slice(0, 3).map(passage),
  };
}

function negatedProduction(s: string): boolean {
  const m = /\bproduction\b/i.exec(s);
  return m ? NEGATED.test(s.slice(0, m.index)) : false;
}

const YEARS_CLAIM = /\b(\d{1,2})\+?\s*(?:years?|yrs?)\b/i;

function years(ls: ResumeLine[], req: Requirement, nowYear: number, base: Pick<Finding, 'requirementKey' | 'passages' | 'suggestedQuestion'>): Finding {
  const min = req.minYears ?? 0;
  const t = topic(req);
  const re = termPattern(req.terms);
  const all = roles(ls, nowYear);
  const relevant = re ? all.filter((r) => re.test(r.header.text) || r.body.some((b) => re.test(b.text))) : all;
  const counted = yearsFromRoles(relevant);
  // A role may use the skill without naming it (Spring Boot work is Java work), so a claim is only
  // called a contradiction when the whole dated timeline cannot hold it.
  const career = yearsFromRoles(all);
  const claims = ls.filter((l) => YEARS_CLAIM.test(l.text) && (!re || re.test(l.text)) && !INSTRUCTION.test(l.text));
  const claimed = claims.length ? Number(YEARS_CLAIM.exec(claims[0].text)![1]) : null;
  const rolePassages = relevant.slice(0, 3).map((r) => passage(r.header));

  if (claimed !== null && all.length > 0 && claimed - career >= 3) {
    return {
      ...base,
      status: 'contradicts',
      reason: `The summary says ${claimed} years of ${t}; all dated roles on the resume cover about ${career}.`,
      passages: [passage(claims[0]), ...all.slice(0, 3).map((r) => passage(r.header))].slice(0, 4),
      suggestedQuestion: `Your summary mentions ${claimed} years of ${t}. Which roles does that include?`,
    };
  }
  if (claimed !== null && relevant.length > 0 && claimed - counted >= 3) {
    return {
      ...base,
      status: 'unclear',
      reason: `Says ${claimed} years of ${t}; dated roles that name ${t} cover about ${counted} of the ${career} years on the resume. Other roles may have used it without naming it.`,
      passages: [passage(claims[0]), ...rolePassages].slice(0, 4),
      suggestedQuestion: `Your summary mentions ${claimed} years of ${t}. Which roles does that include?`,
    };
  }
  const best = Math.max(claimed ?? 0, counted);
  if (best >= min && (claimed !== null || relevant.length > 0)) {
    return {
      ...base,
      status: 'supported',
      reason:
        claimed !== null
          ? `Says ${claimed} years of ${t}${all.length ? `; dated roles cover about ${career} years in total` : ''}.`
          : `Dated roles that mention ${t} add up to about ${counted} years.`,
      passages: [...(claims[0] ? [passage(claims[0])] : []), ...rolePassages].slice(0, 4),
    };
  }
  if (claimed === null && relevant.length === 0) {
    return {
      ...base,
      status: 'not_found',
      reason: `No dated roles or stated years for ${t}. That is not proof of fewer years.`,
      suggestedQuestion: `How many years have you worked with ${t}, and in which roles?`,
    };
  }
  return {
    ...base,
    status: 'unclear',
    reason: `About ${best} years of ${t} found; the job asks for ${min}+. Earlier work may be missing from the resume.`,
    passages: [...(claims[0] ? [passage(claims[0])] : []), ...rolePassages].slice(0, 4),
    suggestedQuestion: `Is there ${t} work before ${relevant[0]?.from ?? 'your first listed role'} that is not on the resume?`,
  };
}

/** Display text for a finding status. Text and icon carry the meaning; colour only adds to it. */
export function statusLabel(s: FindingStatus): { label: string; icon: 'quote' | 'help' | 'alert' | 'minus' | 'file-x' } {
  switch (s) {
    // A check mark is kept for a person's decision. The finder only points at text (outside review, 2026-12-17).
    case 'supported':
      return { label: 'Evidence found', icon: 'quote' };
    case 'unclear':
      return { label: 'Unclear', icon: 'help' };
    case 'contradicts':
      return { label: 'Conflicting', icon: 'alert' };
    case 'not_found':
      return { label: 'Not mentioned', icon: 'minus' };
    case 'unreadable':
      return { label: 'Not read', icon: 'file-x' };
  }
}

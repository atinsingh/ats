/**
 * Talent search logic: what the recruiter typed as search parts, and one search string per outside
 * source. The recruiter opens each one in their own account; Insyght never reads results there.
 * Pure and unit-tested (test/talent.test.ts).
 */

export type Source = 'linkedin' | 'xray' | 'indeed' | 'dice';

export const SOURCES: readonly { id: Source; label: string; note: string }[] = [
  {
    id: 'linkedin',
    label: 'LinkedIn',
    note: 'Opens LinkedIn people search with these words, signed in as you. With a Recruiter seat, paste the copied search there instead.',
  },
  {
    id: 'xray',
    label: 'Google',
    note: 'Opens Google with these words, looking only at public LinkedIn profiles.',
  },
  {
    id: 'indeed',
    label: 'Indeed',
    note: 'Copies the search and opens Indeed’s resume search. Paste it there; you need your own Indeed seat.',
  },
  {
    id: 'dice',
    label: 'Dice',
    note: 'Copies the search and opens Dice talent search. Paste it there; you need your own Dice seat.',
  },
];

/** Where a source's search opens. LinkedIn and Google take the words in the address. */
export function openUrl(source: Source, search: string): string {
  const q = encodeURIComponent(search);
  switch (source) {
    case 'linkedin':
      return `https://www.linkedin.com/search/results/people/?keywords=${q}`;
    case 'xray':
      return `https://www.google.com/search?q=${q}`;
    case 'indeed':
      return 'https://resumes.indeed.com/';
    case 'dice':
      return 'https://www.dice.com/employer/talent/search';
  }
}

export interface SearchParts {
  titles: string[];
  /** Every group must match; any term inside a group may. */
  skills: string[][];
  exclude: string[];
  locations: string[];
}

/** Trims, drops stray quotes and blanks, and removes duplicates ignoring case. */
export function cleanTerms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms) {
    const t = raw.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
    const key = t.toLowerCase();
    if (t && !seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

/** "a, b , c" into terms. */
export const splitTerms = (text: string) => cleanTerms(text.split(','));

const quote = (t: string) => (/\s/.test(t) ? `"${t}"` : t);

/** One term bare, several in brackets joined by OR. Empty for none. */
export function orGroup(terms: readonly string[]): string {
  const q = cleanTerms(terms).map(quote);
  if (!q.length) return '';
  return q.length === 1 ? q[0]! : `(${q.join(' OR ')})`;
}

const and = (parts: readonly string[]) => parts.filter(Boolean).join(' AND ');

export function buildString(parts: SearchParts, source: Source): string {
  const titles = orGroup(parts.titles);
  const skills = parts.skills.map(orGroup).filter(Boolean);
  const exclude = orGroup(parts.exclude);
  const locations = cleanTerms(parts.locations);

  switch (source) {
    case 'linkedin':
      return [and([titles, ...skills]), exclude && `NOT ${exclude}`].filter(Boolean).join(' ');
    case 'xray':
      return [
        'site:linkedin.com/in',
        titles,
        ...skills,
        orGroup(locations),
        ...cleanTerms(parts.exclude).map((t) => `-${quote(t)}`),
        '-intitle:jobs -recruiter',
      ]
        .filter(Boolean)
        .join(' ');
    case 'indeed':
      return [and([titles && `title:${titles}`, ...skills]), exclude && `NOT ${exclude}`]
        .filter(Boolean)
        .join(' ');
    case 'dice':
      return and([titles, ...skills, orGroup(locations)]);
  }
}

/** Why the parts can't make a useful string, or null. */
export function partsProblem(parts: SearchParts): string | null {
  if (!cleanTerms(parts.titles).length && !parts.skills.some((g) => cleanTerms(g).length))
    return 'Add at least one title or skill.';
  return null;
}

/** The search boxes exactly as typed. */
export interface SearchText {
  titles: string;
  must: string;
  exclude: string;
  place: string;
}

/** "java, spring boot or springboot": commas separate must-haves, "or" joins alternatives. */
export const splitMust = (text: string): string[][] =>
  text
    .split(',')
    .map((g) => cleanTerms(g.split(/\s+or\s+/i)))
    .filter((g) => g.length);

/** A place keeps its comma ("Toronto, ON"), so several are separated by "or". */
export const toParts = (t: SearchText): SearchParts => ({
  titles: splitTerms(t.titles),
  skills: splitMust(t.must),
  exclude: splitTerms(t.exclude),
  locations: cleanTerms(t.place.split(/\s+or\s+/i)),
});

export const toText = (p: SearchParts): SearchText => ({
  titles: p.titles.join(', '),
  must: p.skills.map((g) => g.join(' or ')).join(', '),
  exclude: p.exclude.join(', '),
  place: p.locations.join(' or '),
});

/**
 * Extra AI-use notices on the apply form for places with their own rules on AI in hiring (pain 9,
 * IATS-242). Chosen from where the job is. Plain wording, not legal advice: each firm confirms its
 * notices with counsel. Pure and unit-tested (test/notices.test.ts).
 *
 * - NYC Local Law 144: notice before an automated employment decision tool is used, what it looks
 *   at, and the right to ask for another process or an accommodation.
 * - Illinois (Human Rights Act as amended by HB 3773, from 1 Jan 2026): notice when AI is used in
 *   recruitment or hiring.
 * - Colorado AI Act: notice, a way to correct data, and human review of adverse decisions.
 * - California: notice and access rights for automated decision tools.
 * - Ontario (from 1 Jan 2026): a public job posting must say whether AI is used to screen, assess
 *   or select applicants. The general notice already says so.
 * - Quebec (Law 25): the right to know what information was used and to have a person review.
 */

export type Jurisdiction = 'NYC' | 'IL' | 'CO' | 'CA' | 'ON' | 'QC';

const PATTERNS: [Jurisdiction, RegExp][] = [
  ['NYC', /\b(new york,? ny|new york city|nyc|manhattan|brooklyn|queens|bronx|staten island)\b/i],
  ['IL', /\b(illinois|chicago|, ?il)\b/i],
  ['CO', /\b(colorado|denver|boulder|, ?co)\b/i],
  ['CA', /\b(california|san francisco|los angeles|san diego|san jose|, ?ca)\b(?!nada)/i],
  ['QC', /\b(qu[eé]bec|montr[eé]al|laval|gatineau|, ?qc)\b/i],
  ['ON', /\b(ontario|toronto|ottawa|mississauga|brampton|hamilton|waterloo|, ?on)\b/i],
];

/** Where the job is, from its location text. Null when no listed place matches. */
export function jurisdictionOf(location: string | null | undefined): Jurisdiction | null {
  const text = (location ?? '').trim();
  if (!text) return null;
  for (const [j, re] of PATTERNS) if (re.test(text)) return j;
  return null;
}

const NOTICES: Record<Jurisdiction, string[]> = {
  NYC: [
    'This firm uses an automated tool to help assess applications for this New York City job. It compares the skills and years of experience in your resume with the job’s requirements.',
    'You can ask for a different selection process or an accommodation by replying to the firm before your application is reviewed. A summary of the tool’s most recent bias audit is available from the firm on request.',
  ],
  IL: [
    'This firm uses AI to help review applications for this Illinois job. It compares your skills and experience with the job’s requirements and does not use your race, sex, age, ZIP code or other protected traits.',
  ],
  CO: [
    'This firm uses AI to help review applications for this Colorado job. You can ask the firm to correct information about you, and to have a person review any decision not to move you forward.',
  ],
  CA: [
    'This firm uses an automated tool to help review applications for this California job. You can ask the firm what information about you it used and to have a person review a decision.',
  ],
  ON: [],
  QC: [
    'You can ask the firm which information about you was used to assess your application, and ask a person to review any decision about it.',
  ],
};

export function extraNotices(location: string | null | undefined): string[] {
  const j = jurisdictionOf(location);
  return j ? NOTICES[j] : [];
}

/**
 * Pure helpers for ranking the firm's own database for an order (IATS-209). No value imports so
 * node --test can load this file directly.
 */

export type SkillChoice = 'must' | 'nice' | 'off';
export type SkillRow = { skill: string; choice: SkillChoice };

export type SkillMatch = { skill: string; required: boolean; matched: boolean; evidence: string | null };
export type FitResult = {
  candidateProfileId: string;
  fullName: string;
  score: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  matched: SkillMatch[];
  missingRequired: string[];
  missingNiceToHave: string[];
  years: 'MET' | 'NOT_MET' | 'UNKNOWN' | 'NOT_ASKED';
  missingInformation: string[];
  trustLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE_FOUND' | null;
};
export type Ranking = { results: FitResult[]; scanned: number; notScoredUnreadable: number; note: string };
export type Requirements = { required: string[]; niceToHave: string[]; minYears: number | null };

/** Every job skill starts as a must-have; duplicates and blanks are dropped. */
export function initialSkills(skills: readonly string[] | null | undefined): SkillRow[] {
  const seen = new Set<string>();
  const out: SkillRow[] = [];
  for (const raw of skills ?? []) {
    const skill = raw.trim();
    const key = skill.toLowerCase();
    if (!skill || seen.has(key)) continue;
    seen.add(key);
    out.push({ skill, choice: 'must' });
  }
  return out;
}

export function addSkill(rows: SkillRow[], raw: string): SkillRow[] {
  const skill = raw.trim();
  if (!skill || skill.length > 64) return rows;
  if (rows.some((r) => r.skill.toLowerCase() === skill.toLowerCase())) return rows;
  return [...rows, { skill, choice: 'must' }];
}

export function toRequirements(rows: SkillRow[], minYears: string): Requirements {
  const years = minYears.trim() === '' ? null : Number(minYears);
  return {
    required: rows.filter((r) => r.choice === 'must').map((r) => r.skill),
    niceToHave: rows.filter((r) => r.choice === 'nice').map((r) => r.skill),
    minYears: years !== null && Number.isFinite(years) && years >= 0 ? years : null,
  };
}

export function canRank(req: Requirements): boolean {
  return req.required.length + req.niceToHave.length > 0 && req.required.length + req.niceToHave.length <= 40;
}

export function yearsText(years: FitResult['years'], minYears: number | null): string | null {
  switch (years) {
    case 'MET':
      return `Has ${minYears}+ years`;
    case 'NOT_MET':
      return `Fewer than ${minYears} years`;
    case 'UNKNOWN':
      return 'Years not found';
    default:
      return null;
  }
}

export function trustText(level: FitResult['trustLevel']): { label: string; tone: 'danger' | 'warning' | 'muted' | 'ok' } {
  switch (level) {
    case 'HIGH':
      return { label: 'Trust: look closely', tone: 'danger' };
    case 'MEDIUM':
      return { label: 'Trust: check', tone: 'warning' };
    case 'LOW':
      return { label: 'Trust: minor flags', tone: 'muted' };
    case 'NONE_FOUND':
      return { label: 'Trust: no flags', tone: 'ok' };
    default:
      return { label: 'Trust: not checked', tone: 'muted' };
  }
}

export function confidenceText(c: FitResult['confidence']): string {
  return c === 'HIGH' ? 'High confidence' : c === 'MEDIUM' ? 'Medium confidence' : 'Low confidence';
}

export function rankFailureMessage(status: number): string {
  if (status === 422) return 'Pick at least one skill (up to 40).';
  if (status === 401 || status === 403) return 'You are signed out or not allowed to search this database.';
  return 'The ranking could not run. Try again in a moment.';
}

/**
 * The evidence board: one row per person, one cell per skill the order asks for. A cell says
 * whether the resume mentions the skill, never whether the person has it. Pure, so node --test can
 * load it (test/vault-board.test.ts).
 */
import type { FitResult, Requirements } from './vault';

export type BoardCell = {
  skill: string;
  required: boolean;
  /** "unknown" when the ranking said nothing about this skill either way. */
  state: 'found' | 'missing' | 'unknown';
  /** The resume line behind a found skill. Null when the skill only came from the skills list. */
  evidence: string | null;
};

/** What the ranking service writes when it has no resume line to quote, only the parsed skills. */
const LISTED = /^listed in parsed skills:/i;

const key = (s: string) => s.trim().toLowerCase();

/** Cells in the order the recruiter asked: must-haves first. The service returns skills in lower case. */
export function boardCells(req: Requirements, r: FitResult): BoardCell[] {
  const found = new Map(r.matched.map((m) => [key(m.skill), m]));
  const missing = new Set([...r.missingRequired, ...r.missingNiceToHave].map(key));
  const cell = (skill: string, required: boolean): BoardCell => {
    const hit = found.get(key(skill));
    if (hit) {
      const line = hit.evidence?.trim() ?? '';
      // Never show a system note as if the person had written it.
      return {
        skill,
        required,
        state: 'found',
        evidence: line && !LISTED.test(line) ? line : null,
      };
    }
    return {
      skill,
      required,
      state: missing.has(key(skill)) ? 'missing' : 'unknown',
      evidence: null,
    };
  };
  return [...req.required.map((s) => cell(s, true)), ...req.niceToHave.map((s) => cell(s, false))];
}

/** "Resume shows all 5 must-haves" or "Resume shows 3 of 5 must-haves". */
export function coverageText(cells: readonly BoardCell[]): string | null {
  const must = cells.filter((c) => c.required);
  if (!must.length) return null;
  const n = must.filter((c) => c.state === 'found').length;
  if (must.length === 1)
    return n ? 'Resume shows the must-have' : 'Resume does not show the must-have';
  return n === must.length
    ? `Resume shows all ${n} must-haves`
    : `Resume shows ${n} of ${must.length} must-haves`;
}

/** "12 people checked in 0.4 seconds", from a time measured in the browser. */
export function scanText(scanned: number, ms: number): string {
  const people = `${scanned.toLocaleString('en-US')} ${scanned === 1 ? 'person' : 'people'} checked`;
  const s = ms / 1000;
  return s < 0.1 ? `${people} in under 0.1 seconds` : `${people} in ${s.toFixed(1)} seconds`;
}

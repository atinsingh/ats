import type { FitResult } from '../vault/vault.ts';

/** Most applicants scored in one call; candidate-service refuses more (IATS-221). */
export const APPLICANT_BATCH_LIMIT = 500;

export type ApplicantRef = { candidateProfileId: string; appliedAt: string };

export type ApplicantsFitRequest = {
  candidateIds: string[];
  /** Null when the job lists no skills: the answer then carries names and Trust only. */
  requirements: { required: string[]; niceToHave: string[]; minYears: number | null } | null;
};

/**
 * The body for POST /api/v1/fit/candidates: the job's skills as must-haves, its minimum years, and
 * each applicant once. Without job skills the requirements are null: names and Trust still come
 * back, Fit does not. Null when there are no applicants.
 */
export function applicantsFitRequest(
  jobSkills: readonly string[] | null | undefined,
  minYears: number | null | undefined,
  apps: readonly ApplicantRef[],
): ApplicantsFitRequest | null {
  const seen = new Set<string>();
  const required: string[] = [];
  for (const raw of jobSkills ?? []) {
    const s = raw.trim();
    if (!s || s.length > 64 || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    required.push(s);
  }
  if (apps.length === 0) return null;
  const ids = [...new Set(apps.map((a) => a.candidateProfileId))].slice(0, APPLICANT_BATCH_LIMIT);
  const requirements = required.length
    ? { required: required.slice(0, 40), niceToHave: [], minYears: minYears ?? null }
    : null;
  return { candidateIds: ids, requirements };
}

/** Index the batch answer by candidate. */
export function fitsById(results: readonly FitResult[] | null): Map<string, FitResult> {
  return new Map((results ?? []).map((r) => [r.candidateProfileId, r]));
}

/** True when the answer measured Fit (the job had skills). */
export function measured(f: FitResult | undefined): f is FitResult {
  return !!f && !f.missingInformation.some((m) => m.startsWith('Fit not measured'));
}

/**
 * List order. "fit" puts the highest Fit first and people without a score last (newest first
 * among them); every applicant stays in the list. Anything else keeps newest first.
 */
export function sortApplicants<T extends ApplicantRef>(apps: readonly T[], fits: Map<string, FitResult>, sort: string): T[] {
  const newest = (a: T, b: T) => Date.parse(b.appliedAt) - Date.parse(a.appliedAt);
  if (sort !== 'fit') return [...apps].sort(newest);
  return [...apps].sort((a, b) => {
    const ga = fits.get(a.candidateProfileId);
    const gb = fits.get(b.candidateProfileId);
    const fa = measured(ga) ? ga.score : null;
    const fb = measured(gb) ? gb.score : null;
    if (fa == null && fb == null) return newest(a, b);
    if (fa == null) return 1;
    if (fb == null) return -1;
    return fb - fa || newest(a, b);
  });
}

/** Short label for a card, e.g. "Fit 67 · Medium confidence · missing kafka". */
export function fitLine(f: FitResult | undefined): string | null {
  if (!measured(f)) return null;
  const conf = f.confidence === 'HIGH' ? 'High confidence' : f.confidence === 'MEDIUM' ? 'Medium confidence' : 'Low confidence';
  const missing = f.missingRequired.length ? ` · missing ${f.missingRequired.slice(0, 2).join(', ')}${f.missingRequired.length > 2 ? '…' : ''}` : '';
  return `Fit ${f.score} · ${conf}${missing}`;
}

import { applicantsFitRequest, measured, type ApplicantsFitRequest } from '../applicants/applicants.ts';
import type { FitResult } from '../vault/vault.ts';
import { placementStatus, type Placement } from './placements.ts';

/**
 * Redeployment (pain 8): contractors whose assignment ends within ENDING_DAYS without an agreed
 * extension, matched against the firm's open orders with the same Fit ranking as the vault.
 * Advice only: it lists orders worth a call, and the recruiter decides. Pure and unit-tested
 * (test/redeploy.test.ts).
 */

/** Open orders checked per page load. */
export const MAX_ORDERS = 20;
/** Orders shown per contractor. */
export const MAX_MATCHES = 3;
/** Below this Fit an order is not worth suggesting. */
export const MIN_FIT = 40;

export type OpenOrder = {
  id: string;
  title: string;
  skills?: string[] | null;
  experienceMinYears?: number | null;
};

/** Ending soon, no agreed extension, and a known candidate: the people to redeploy. */
export function redeployable(rows: readonly Placement[], today: string): Placement[] {
  return rows.filter(
    (p) =>
      !!p.candidateProfileId &&
      placementStatus(p, today) === 'ending' &&
      p.extension !== 'agreed' &&
      p.extension !== 'asked',
  );
}

/** One Fit request per open order that lists skills, each covering every redeployable contractor. */
export function orderFitRequests(
  people: readonly Placement[],
  orders: readonly OpenOrder[],
): { order: OpenOrder; body: ApplicantsFitRequest }[] {
  const refs = people.map((p) => ({ candidateProfileId: p.candidateProfileId!, appliedAt: p.start }));
  const out: { order: OpenOrder; body: ApplicantsFitRequest }[] = [];
  for (const order of orders.slice(0, MAX_ORDERS)) {
    const body = applicantsFitRequest(order.skills, order.experienceMinYears ?? null, refs);
    if (body?.requirements) out.push({ order, body });
  }
  return out;
}

export type OrderMatch = { jobId: string; title: string; score: number; missing: string[] };

/**
 * Best open orders for each contractor, highest Fit first, leaving out the job they are on now
 * and anything under MIN_FIT. Keyed by placement id.
 */
export function redeployMatches(
  people: readonly Placement[],
  answers: readonly { order: OpenOrder; fits: readonly FitResult[] }[],
): Map<string, OrderMatch[]> {
  const out = new Map<string, OrderMatch[]>();
  for (const p of people) {
    const matches: OrderMatch[] = [];
    for (const { order, fits } of answers) {
      if (order.id === p.jobId) continue;
      const f = fits.find((r) => r.candidateProfileId === p.candidateProfileId);
      if (!measured(f) || f.score < MIN_FIT) continue;
      matches.push({ jobId: order.id, title: order.title, score: f.score, missing: f.missingRequired });
    }
    matches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    out.set(p.id, matches.slice(0, MAX_MATCHES));
  }
  return out;
}

/** One line under the contractor's row. */
export function matchText(matches: readonly OrderMatch[] | undefined): string {
  if (!matches) return '';
  if (matches.length === 0) return 'No open order fits yet. Check the vault for new orders next week.';
  return `Fits ${matches.length === 1 ? 'an open order' : `${matches.length} open orders`}`;
}

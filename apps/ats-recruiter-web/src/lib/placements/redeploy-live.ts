import { createJobocateClient } from '@jobocate/api-sdk';

import type { RecruiterConfig } from '../recruiter-config';
import type { FitResult } from '../vault/vault';
import type { Placement } from './placements';
import {
  MAX_ORDERS,
  orderFitRequests,
  redeployable,
  redeployMatches,
  type OrderMatch,
} from './redeploy';

/**
 * Open orders that fit each contractor ending soon, by placement id. Null when the job or
 * candidate service can't be reached; the Placements page then shows no suggestions. One Fit call
 * per open order, all in parallel; an order whose call fails is skipped.
 */
export async function loadRedeployMatches(
  cfg: RecruiterConfig,
  rows: readonly Placement[],
  today: string,
): Promise<Map<string, OrderMatch[]> | null> {
  const people = redeployable(rows, today);
  if (people.length === 0) return new Map();
  if (!cfg.jobServiceUrl || !cfg.candidateServiceUrl) return null;
  const jobs = createJobocateClient({
    baseUrl: cfg.jobServiceUrl,
    getTenantId: () => cfg.tenantId,
    getAccessToken: () => cfg.accessToken,
  });
  let orders;
  try {
    orders = await jobs.jobs.listForRecruiter({ status: 'PUBLISHED', limit: MAX_ORDERS });
  } catch {
    return null;
  }
  const url = `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/fit/candidates`;
  const settled = await Promise.allSettled(
    orderFitRequests(people, orders).map(async ({ order, body }) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...cfg.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`fit ${res.status}`);
      return { order, fits: (await res.json()) as FitResult[] };
    }),
  );
  const answers = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  return redeployMatches(people, answers);
}

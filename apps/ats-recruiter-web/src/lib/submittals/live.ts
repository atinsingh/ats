import type { SubmittalRecord, SubmittalStatus as ApiSubmittalStatus } from '@jobocate/api-sdk';

import type { Submittal, SubmittalStatus } from './submittals';

/** Real submittals from application-service, shaped for the Submittals list. */

const STATUS: Record<ApiSubmittalStatus, SubmittalStatus> = {
  AWAITING_APPROVAL: 'awaiting-approval',
  CLIENT_REVIEWING: 'client-reviewing',
  INTERVIEW: 'interview',
  OFFER: 'offer',
  CLIENT_PASSED: 'client-passed',
  WITHDRAWN: 'withdrawn',
};

/** Names looked up from candidate-service and job-service, by id. */
export interface SubmittalNames {
  candidates: ReadonlyMap<string, string>;
  jobs: ReadonlyMap<string, string>;
  clients: ReadonlyMap<string, string>;
}

/** Same rule as the Clients list: "You", "Teammate" or "Unassigned". */
function ownerLabel(ownerUserId: string | null | undefined, viewerUserId: string): string {
  if (!ownerUserId) return 'Unassigned';
  return ownerUserId === viewerUserId ? 'You' : 'Teammate';
}

/** The latest note, or a plain default for the status. */
function latestOf(r: SubmittalRecord): string {
  if (r.latestNote) return r.latestNote;
  if (r.status === 'AWAITING_APPROVAL') return 'Waiting for your approval';
  return '';
}

export function toSubmittalRows(
  rows: readonly SubmittalRecord[],
  names: SubmittalNames,
  viewerUserId: string,
  /** Stage and next interview by application id. */
  stages: ReadonlyMap<string, { stage: string; bookedAt?: string }> = new Map(),
  /** IATS-271: reply-by dates of open shortlist links, by submittal id. */
  replyBy: ReadonlyMap<string, { replyBy: string; replyByZone?: string | null }> = new Map(),
): Submittal[] {
  return rows.map((r) => ({
    id: r.id,
    jobId: r.jobId,
    passReason: r.passReason ?? undefined,
    candidate: names.candidates.get(r.candidateProfileId) ?? 'Candidate not found',
    job: names.jobs.get(r.jobId) ?? 'Job not found',
    client: r.clientId ? (names.clients.get(r.clientId) ?? 'Client not found') : 'No client set',
    channel: r.channel || 'Direct',
    status: STATUS[r.status] ?? 'awaiting-approval',
    billRate: r.billRate ?? undefined,
    ...(r.belowMarginFloor && r.margin != null
      ? {
          block: {
            kind: 'margin' as const,
            detail: `Margin ${Math.round(r.margin * 1000) / 10}% is under your floor`,
          },
        }
      : {}),
    submittedAt: r.submittedAt ?? undefined,
    lastClientActivityAt: r.lastClientActivityAt ?? undefined,
    latest: latestOf(r),
    owner: ownerLabel(r.ownerUserId, viewerUserId),
    candidateId: r.candidateProfileId,
    applicationId: r.applicationId,
    ...(r.clientAvailability ? { clientAvailability: r.clientAvailability } : {}),
    ...(r.replyWaiting ? { replyWaiting: true } : {}),
    ...(r.mailDelivery ? { mailDelivery: r.mailDelivery } : {}),
    ...(r.sendFailed || r.mailDelivery === 'FAILED' || r.mailDelivery === 'BOUNCED'
      ? { sendFailed: true }
      : {}),
    ...(replyBy.has(r.id)
      ? {
          replyBy: replyBy.get(r.id)!.replyBy,
          ...(replyBy.get(r.id)!.replyByZone
            ? { replyByZone: replyBy.get(r.id)!.replyByZone! }
            : {}),
        }
      : {}),
    ...stages.get(r.applicationId),
  }));
}

/** Unique values in first-seen order, capped so the page makes a bounded number of lookups. */
export function idsToLookUp(values: readonly (string | null | undefined)[], cap = 25): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))].slice(0, cap);
}

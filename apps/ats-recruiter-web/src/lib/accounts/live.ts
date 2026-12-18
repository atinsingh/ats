import type { ClientContact, Job, PlacementRecord, SubmittalRecord } from '@jobocate/api-sdk';

import type { AccountContact, AccountOrder } from './account';

/** Live contacts from job-service, shaped for the account page. */
export function toAccountContacts(rows: readonly ClientContact[]): AccountContact[] {
  return rows.map((c) => ({
    id: c.id,
    fullName: c.fullName,
    title: c.title ?? null,
    email: c.email ?? null,
    phone: c.phone ?? null,
    role: c.role,
    primary: c.primary,
    active: c.active,
    lastContactAt: c.lastContactAt ?? null,
  }));
}

const SENT = new Set(['CLIENT_REVIEWING', 'INTERVIEW', 'OFFER', 'CLIENT_PASSED']);

/**
 * The client's job orders with their PIC (from the contacts' requisitions), submittal counts and
 * placements. Only jobs whose organizationId is this client count.
 */
export function toAccountOrders(
  clientId: string,
  jobs: readonly Job[],
  contacts: readonly ClientContact[],
  submittals: readonly SubmittalRecord[],
  placements: readonly PlacementRecord[],
  now: Date,
  recruiterName: (userId: string | null | undefined) => string | null = () => null,
): AccountOrder[] {
  const pic = new Map<string, string>();
  for (const c of contacts) for (const r of c.requisitions) pic.set(r.jobId, c.id);
  return jobs
    .filter((j) => j.organizationId === clientId)
    .map((j) => {
      const subs = submittals.filter((s) => s.jobId === j.id);
      return {
        id: j.id,
        title: j.title,
        status: j.status,
        // Drafts have no publish date yet; they count as opened now.
        openedAt: j.publishedAt ?? now.toISOString(),
        picId: pic.get(j.id) ?? null,
        recruiter: recruiterName(subs[0]?.ownerUserId),
        submitted: subs.filter((s) => SENT.has(s.status)).length,
        awaitingClient: subs.filter((s) => s.status === 'CLIENT_REVIEWING').length,
        placed: placements.filter((p) => p.jobId === j.id).length,
      };
    })
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

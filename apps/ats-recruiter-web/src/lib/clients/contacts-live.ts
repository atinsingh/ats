import type { CandidateNameDisplay } from '@jobocate/api-sdk';

import type { RecruiterConfig } from '../recruiter-config';
import { recruiterClient } from '../submittals/names';

export type SavedContact = { name: string; email: string | null };

/** Active contacts by client, primary first. A client whose contacts fail to load is left empty. */
export async function loadContacts(
  cfg: RecruiterConfig,
  clientIds: readonly string[],
): Promise<Map<string, SavedContact[]>> {
  if (!cfg.jobServiceUrl) return new Map();
  const { clients } = recruiterClient(cfg, cfg.jobServiceUrl);
  return new Map(
    await Promise.all(
      [...new Set(clientIds)].map(async (id) => {
        const rows = await clients.contacts(id).catch(() => []);
        return [
          id,
          rows
            .filter((c) => c.active)
            .sort((a, b) => Number(b.primary) - Number(a.primary))
            .map((c) => ({ name: c.fullName, email: c.email ?? null })),
        ] as const;
      }),
    ),
  );
}

/**
 * How each client sees people on shortlist links (IATS-271), to explain it before a link is made.
 * The service reads the client's own setting itself; this only shows it.
 */
export async function loadNameDisplay(
  cfg: RecruiterConfig,
  clientIds: readonly string[],
): Promise<Map<string, CandidateNameDisplay>> {
  if (!cfg.jobServiceUrl) return new Map();
  const { clients } = recruiterClient(cfg, cfg.jobServiceUrl);
  const out = new Map<string, CandidateNameDisplay>();
  await Promise.all(
    [...new Set(clientIds)].map(async (id) => {
      const c = await clients.get(id).catch(() => null);
      if (c?.candidateNameDisplay) out.set(id, c.candidateNameDisplay);
    }),
  );
  return out;
}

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

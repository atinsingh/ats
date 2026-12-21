/**
 * Client shortlist links, recruiter side (IATS-239). Pure helpers: no value imports, so node --test
 * loads this file directly.
 */

export type ShortlistRecord = {
  id: string;
  candidateProfileId: string;
  jobId: string;
  clientId?: string | null;
  status: string;
  billRate?: number | null;
};
export type Names = {
  candidates: ReadonlyMap<string, string>;
  jobs: ReadonlyMap<string, string>;
  clients: ReadonlyMap<string, string>;
};
export type ShortlistGroup = {
  key: string;
  jobId: string;
  clientId: string;
  jobTitle: string;
  clientName: string;
  /** People saved on the client's account, primary contact first. */
  contacts?: { name: string; email: string | null }[];
  people: {
    submittalId: string;
    candidateId: string;
    name: string;
    billRate?: number | null;
    /** A trust flag: a person checks before anything about them is written. */
    held?: boolean;
    /** From the recruiter's approved call note, for them to add if the client may read it. */
    availability?: string | null;
    /** Starting text for the summary box. */ summary: string;
  }[];
};
export type LinkSummary = {
  id: string;
  jobId: string;
  clientId: string;
  contactName: string;
  createdAt: string;
  expiresAt: string;
  open: boolean;
  firstViewedAt: string | null;
  lastResponseAt: string | null;
  people: number;
  waiting: number;
  quiet: boolean;
};

const WITH_CLIENT = new Set(['CLIENT_REVIEWING', 'INTERVIEW', 'OFFER']);
const MAX_PEOPLE = 25;
/** The service refuses a longer summary. */
export const MAX_SUMMARY = 500;

/** People with a client, grouped by order and client: one shortlist link each. */
export function shortlistGroups(rows: readonly ShortlistRecord[], names: Names): ShortlistGroup[] {
  const groups = new Map<string, ShortlistGroup>();
  for (const r of rows) {
    if (!r.clientId || !WITH_CLIENT.has(r.status)) continue;
    const key = `${r.jobId}:${r.clientId}`;
    const g = groups.get(key) ?? {
      key,
      jobId: r.jobId,
      clientId: r.clientId,
      jobTitle: names.jobs.get(r.jobId) ?? 'Job',
      clientName: names.clients.get(r.clientId) ?? 'Client',
      people: [],
    };
    const name = names.candidates.get(r.candidateProfileId);
    // A person whose name could not be looked up is left out rather than shared as "unknown".
    if (name && g.people.length < MAX_PEOPLE) {
      g.people.push({
        submittalId: r.id,
        candidateId: r.candidateProfileId,
        name,
        billRate: r.billRate,
        summary: r.billRate ? `Rate: $${r.billRate}/hr.` : '',
      });
    }
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.people.length > 0);
}

/** The saved address for the name in the box. A name nobody saved gets no address. */
export function contactEmail(g: ShortlistGroup, name: string): string | undefined {
  const same = (g.contacts ?? []).filter(
    (c) => c.name.toLowerCase() === name.trim().toLowerCase() && c.email,
  );
  return same.length === 1 ? same[0]!.email! : undefined;
}

export function shortlistUrl(portalBase: string, token: string): string {
  return `${portalBase.replace(/\/$/, '')}/shortlist/${encodeURIComponent(token)}`;
}

/** One line on where a link stands, quiet clients first in the wording. */
export function linkState(l: LinkSummary): { text: string; tone: 'warning' | 'muted' | 'ok' } {
  if (!l.open) return { text: 'Closed', tone: 'muted' };
  if (l.quiet) {
    return {
      text: l.firstViewedAt
        ? `Opened, no answer for 3+ days: ${l.waiting} still waiting. Chase ${l.contactName}.`
        : `Not opened in 3+ days. Chase ${l.contactName}.`,
      tone: 'warning',
    };
  }
  if (l.waiting === 0) return { text: 'All answered', tone: 'ok' };
  return {
    text: l.firstViewedAt ? `Opened, ${l.waiting} waiting` : 'Sent, not opened yet',
    tone: 'muted',
  };
}

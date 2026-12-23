import type { Job } from '@jobocate/api-sdk';

import { applicantsFitRequest, fitsById } from '../applicants/applicants';
import { loadContacts, type SavedContact } from '../clients/contacts-live';
import { checkJobOrder } from '../jobs/order-quality';
import { loadSubmittals } from '../live/loaders';
import { loadWaiting } from '../mail/waiting-live';
import { withWaiting } from '../submittals/chase';
import type { RecruiterConfig } from '../recruiter-config';
import type { ShortlistGroup } from '../shortlists/shortlists';
import { recruiterClient } from '../submittals/names';
import { chasesDue, unclearPasses, type Submittal } from '../submittals/submittals';
import { assignmentNotes, type AssignmentNote } from '../vault/assignment';
import type { FitResult, Ranking } from '../vault/vault';
import {
  clientNote,
  clientQuestion,
  held,
  spokenAvailability,
  worthACall,
  type Order,
} from './draft';

/** shortcut: the 10 newest open orders are worked, page through them when a desk carries more. */
const ORDERS = 10;
/** Sent to the page so that skipping someone brings up the next person. */
const PEOPLE = 6;
const UNCLEAR_SHOWN = 5;

export type Found = { fit: FitResult; email: string | null; assignment: AssignmentNote | null };
export type OrderWork = {
  jobId: string;
  order: Order;
  clientId: string | null;
  clientName: string | null;
  onOrder: number;
  found: Found[];
  /** The ranking or the order's people could not be read, so "nobody" would mislead. */
  failed: boolean;
  asks: string[];
  contact: SavedContact | null;
  /** Passes in a row without a reason: how many, and the newest few to fill in. */
  unclear: { count: number; people: { id: string; name: string }[] } | null;
};
export type Chase = { submittal: Submittal; contact: SavedContact | null };

export const toOrder = (job: Job): Order => ({
  title: job.title,
  place: [job.locationCity, job.locationRegion].filter(Boolean).join(', '),
  skills:
    applicantsFitRequest(job.skills, null, [{ candidateProfileId: '', appliedAt: '' }])!
      .requirements?.required ?? [],
  minYears: job.experienceMinYears ?? null,
});

async function post<T>(cfg: RecruiterConfig, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${cfg.candidateServiceUrl!.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { ...cfg.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return (await res.json()) as T;
}

/** Everything the AI Recruiter has ready, worked out when the page opens. Null when it cannot run. */
export async function loadWork(
  cfg: RecruiterConfig,
  now: Date,
  today: string,
): Promise<{ orders: OrderWork[]; chases: Chase[] } | null> {
  if (!cfg.jobServiceUrl || !cfg.applicationServiceUrl || !cfg.candidateServiceUrl) return null;
  const jobsApi = recruiterClient(cfg, cfg.jobServiceUrl);
  const apps = recruiterClient(cfg, cfg.applicationServiceUrl);
  const people = recruiterClient(cfg, cfg.candidateServiceUrl);
  let jobs: Job[];
  try {
    jobs = await jobsApi.jobs.listForRecruiter({ status: 'PUBLISHED', limit: ORDERS });
  } catch {
    return null;
  }
  const [read, placements, clients, waiting] = await Promise.all([
    loadSubmittals(cfg),
    apps.placements.list(500).catch(() => []),
    jobsApi.clients.list().catch(() => []),
    loadWaiting(cfg),
  ]);
  // The server's waiting list too, in case a reply came in after the list was read.
  const submittals = read ? withWaiting(read, waiting) : read;
  const clientNames = new Map(clients.map((c) => [c.id, c.name]));
  const quiet = chasesDue(submittals ?? [], now);
  const clientId = (name: string) => clients.find((c) => c.name === name)?.id;
  const contacts = await loadContacts(cfg, [
    ...jobs.flatMap((j) => j.organizationId ?? []),
    ...quiet.flatMap((s) => clientId(s.client) ?? []),
  ]);
  const away = assignmentNotes(placements, today);
  const emails = new Map<string, Promise<string | null>>();
  const email = (id: string) => {
    if (!emails.has(id)) {
      emails.set(
        id,
        people.recruiterCandidates.get(id).then(
          (c) => c.email || null,
          () => null,
        ),
      );
    }
    return emails.get(id)!;
  };

  const orders = await Promise.all(
    jobs.map(async (job): Promise<OrderWork> => {
      const order = toOrder(job);
      const passes = unclearPasses(submittals ?? [], job.id);
      const base = {
        unclear: passes.length
          ? {
              count: passes.length,
              people: await Promise.all(
                passes.slice(0, UNCLEAR_SHOWN).map(async (s) => ({
                  id: s.id,
                  // The submittals list looks up only its newest names, so ask for these by id.
                  name: await people.recruiterCandidates.get(s.candidateId!).then(
                    (c) => c.fullName || s.candidate,
                    () => s.candidate,
                  ),
                })),
              ),
            }
          : null,
        jobId: job.id,
        order,
        clientId: job.organizationId ?? null,
        clientName: (job.organizationId && clientNames.get(job.organizationId)) || null,
        asks: checkJobOrder(job)
          .gaps.filter((g) => g.tone === 'fix')
          .flatMap((g) => clientQuestion(g.ask) ?? []),
        contact: (job.organizationId && contacts.get(job.organizationId)?.[0]) || null,
      };
      try {
        const on = await apps.recruiterApplications.listForJob(job.id);
        // Nothing to look for until the client says what matters.
        const ranking = order.skills.length
          ? await post<Ranking>(cfg, '/api/v1/fit/rank', {
              required: order.skills,
              niceToHave: [],
              minYears: order.minYears,
            })
          : null;
        const found = worthACall(
          order,
          ranking?.results ?? [],
          new Set(on.map((a) => a.candidateProfileId)),
        ).slice(0, PEOPLE);
        return {
          ...base,
          onOrder: on.filter((a) => !['REJECTED', 'WITHDRAWN', 'EXPIRED'].includes(a.status))
            .length,
          failed: false,
          found: await Promise.all(
            found.map(async (fit) => ({
              fit,
              email: await email(fit.candidateProfileId),
              assignment: away[fit.candidateProfileId] ?? null,
            })),
          ),
        };
      } catch {
        return { ...base, onOrder: 0, failed: true, found: [] };
      }
    }),
  );
  return {
    // Emptiest orders first: they are furthest from a shortlist.
    orders: orders.sort((a, b) => a.onOrder - b.onOrder),
    chases: quiet.map((submittal) => ({
      submittal,
      contact: contacts.get(clientId(submittal.client) ?? '')?.[0] ?? null,
    })),
  };
}

/** Fills each person's starting text on the shortlists. Anyone it cannot read keeps the rate line. */
export async function draftNotes(cfg: RecruiterConfig, groups: ShortlistGroup[]): Promise<void> {
  if (!cfg.jobServiceUrl || !cfg.candidateServiceUrl) return;
  const { jobs } = recruiterClient(cfg, cfg.jobServiceUrl);
  const drafts = cfg.applicationServiceUrl
    ? recruiterClient(cfg, cfg.applicationServiceUrl).aiArtifacts
    : null;
  await Promise.all(
    groups.map(async (g) => {
      try {
        const job = await jobs.get(g.jobId);
        await Promise.all(
          g.people.map(async (p) => {
            const rows = await drafts
              ?.listForSubject('CANDIDATE_PROFILE', p.candidateId, 100)
              .catch(() => []);
            p.availability = spokenAvailability(rows ?? [], g.jobId);
          }),
        );
        const req = applicantsFitRequest(
          job.skills,
          job.experienceMinYears,
          g.people.map((p) => ({ candidateProfileId: p.candidateId, appliedAt: '' })),
        );
        if (!req?.requirements) return;
        const fits = fitsById(await post<FitResult[]>(cfg, '/api/v1/fit/candidates', req));
        for (const p of g.people) {
          const fit = fits.get(p.candidateId);
          if (!fit) continue;
          p.held = held(fit);
          p.summary = clientNote(toOrder(job), fit, p.billRate);
        }
      } catch {
        // The box opens with the rate only, as before.
      }
    }),
  );
}

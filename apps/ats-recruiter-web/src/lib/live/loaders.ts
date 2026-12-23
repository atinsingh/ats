import type { PlacementRecord, SubmittalRecord } from '@jobocate/api-sdk';

import type { Interview } from '../interviews/interviews';
import { applicationIdsToLookUp, jobIdsToLookUp, toAgendaRows } from '../interviews/live';
import { toPlacementRows } from '../placements/live';
import type { Placement } from '../placements/placements';
import { buildFloor, type FloorRow } from '../home/floor';
import type { RecruiterConfig } from '../recruiter-config';
import { artifactToProposal, submittalToProposal } from '../review/artifacts';
import type { Proposal } from '../review/queue';
import { idsToLookUp, toSubmittalRows } from '../submittals/live';
import { loadSubmittalNames, recruiterClient } from '../submittals/names';
import type { Submittal } from '../submittals/submittals';

/**
 * Server-side loaders shared by the module pages and the Command center. Each returns null when its
 * service can't be reached, so the caller falls back to labelled representative data.
 */

const QUEUE_LIMIT = 100;

/**
 * Real AI drafts and submittals waiting for approval, oldest due first. Null only when neither
 * call answers; one failing still shows the other.
 */
export async function loadLiveProposals(cfg: RecruiterConfig): Promise<Proposal[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  const api = recruiterClient(cfg, cfg.applicationServiceUrl);
  const now = new Date();
  const [artifacts, submittals] = await Promise.allSettled([
    api.aiArtifacts.reviewQueue(QUEUE_LIMIT),
    api.submittals.list({ status: 'AWAITING_APPROVAL', limit: QUEUE_LIMIT }),
  ]);
  if (artifacts.status === 'rejected' && submittals.status === 'rejected') return null;
  const out: Proposal[] = [];
  if (artifacts.status === 'fulfilled') {
    out.push(...artifacts.value.map((a) => artifactToProposal(a, now)));
  }
  if (submittals.status === 'fulfilled' && submittals.value.length) {
    const names = await loadSubmittalNames(cfg, submittals.value);
    out.push(...submittals.value.map((s) => submittalToProposal(s, names, now)));
  }
  return out.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
}

/** This week's real interviews, with job titles looked up. */
export async function loadAgenda(cfg: RecruiterConfig): Promise<Interview[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  try {
    const rows = await recruiterClient(cfg, cfg.applicationServiceUrl).interviews.upcoming({
      limit: 100,
    });
    const titles = new Map<string, string>();
    if (cfg.jobServiceUrl) {
      const jobs = recruiterClient(cfg, cfg.jobServiceUrl);
      await Promise.all(
        jobIdsToLookUp(rows).map(async (id) => {
          try {
            titles.set(id, (await jobs.jobs.get(id)).title);
          } catch {
            // A missing or unreachable job leaves "Job not found" on that row.
          }
        }),
      );
    }
    const names = new Map<string, string>();
    if (cfg.candidateServiceUrl) {
      const apps = recruiterClient(cfg, cfg.applicationServiceUrl);
      const people = recruiterClient(cfg, cfg.candidateServiceUrl);
      await Promise.all(
        applicationIdsToLookUp(rows).map(async (id) => {
          try {
            const app = await apps.recruiterApplications.get(id);
            names.set(id, (await people.recruiterCandidates.get(app.candidateProfileId)).fullName);
          } catch {
            // The row still shows the interview type and job.
          }
        }),
      );
    }
    return toAgendaRows(rows, titles, names);
  } catch {
    return null;
  }
}

/** The tenant's real submittals, or only one application's, with names looked up. */
export async function loadSubmittals(
  cfg: RecruiterConfig,
  applicationId?: string,
): Promise<Submittal[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  let rows: SubmittalRecord[];
  try {
    rows = await recruiterClient(cfg, cfg.applicationServiceUrl).submittals.list({ limit: 200 });
    if (applicationId) rows = rows.filter((r) => r.applicationId === applicationId);
  } catch {
    return null;
  }
  const [names, stages, replyBy] = await Promise.all([
    loadSubmittalNames(cfg, rows),
    loadStages(cfg, rows),
    loadReplyBy(cfg, rows),
  ]);
  return toSubmittalRows(rows, names, cfg.recruiterUserId, stages, replyBy);
}

/**
 * IATS-271: a client on an open shortlist link was given a reply-by date, so they are chased after
 * it. Asked for the people still with a client on this page, from every open link (not a capped
 * list); the earliest date wins. None when it can't be read.
 */
async function loadReplyBy(
  cfg: RecruiterConfig,
  rows: readonly SubmittalRecord[],
): Promise<Map<string, { replyBy: string; replyByZone: string | null }>> {
  const ids = rows.filter((r) => r.status === 'CLIENT_REVIEWING').map((r) => r.id);
  if (!ids.length) return new Map();
  const found = await recruiterClient(cfg, cfg.applicationServiceUrl!)
    .shortlists.replyBy(ids.slice(0, 500))
    .catch(() => []);
  return new Map(
    found.map((f) => [f.submittalId, { replyBy: f.replyBy, replyByZone: f.replyByZone }]),
  );
}

/** Where each person a client has answered about now stands, and their next booked interview. */
async function loadStages(cfg: RecruiterConfig, rows: readonly SubmittalRecord[]) {
  const apps = recruiterClient(cfg, cfg.applicationServiceUrl!);
  // shortcut: reads the 50 newest answers, use a service-side "reply waiting" filter past that.
  const ids = idsToLookUp(
    rows
      .filter((r) => ['INTERVIEW', 'OFFER', 'CLIENT_PASSED'].includes(r.status))
      .map((r) => r.applicationId),
    50,
  );
  const booked = new Map<string, string>();
  if (ids.length) {
    const interviews = await apps.interviews.upcoming({ limit: 100 }).catch(() => []);
    for (const i of interviews) {
      const live = i.status === 'SCHEDULED' || i.status === 'RESCHEDULED';
      if (live && !booked.has(i.applicationId)) booked.set(i.applicationId, i.scheduledStart);
    }
  }
  return new Map(
    await Promise.all(
      ids.map(async (id) => {
        const stage = await apps.recruiterApplications.get(id).then(
          (a) => a.status as string,
          () => 'UNKNOWN',
        );
        return [id, { stage, bookedAt: booked.get(id) }] as const;
      }),
    ),
  );
}

/** The tenant's real placements, with names looked up. */
export async function loadPlacements(cfg: RecruiterConfig): Promise<Placement[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  let rows: PlacementRecord[];
  try {
    rows = await recruiterClient(cfg, cfg.applicationServiceUrl).placements.list(200);
  } catch {
    return null;
  }
  return toPlacementRows(rows, await loadSubmittalNames(cfg, rows));
}

/** Open orders read for the floor on the Command center. */
const FLOOR_JOBS = 25;

/** Every open order with the people on it. Null when the orders themselves cannot be read. */
export async function loadFloor(cfg: RecruiterConfig, now: Date): Promise<FloorRow[] | null> {
  if (!cfg.jobServiceUrl || !cfg.applicationServiceUrl) return null;
  let jobs: { id: string; title: string }[];
  try {
    jobs = await recruiterClient(cfg, cfg.jobServiceUrl).jobs.listForRecruiter({
      status: 'PUBLISHED',
      limit: FLOOR_JOBS,
    });
  } catch {
    return null;
  }
  return floorFor(cfg, jobs, now);
}

/** These orders with the people on them. Null when application-service is not set. */
export async function floorFor(
  cfg: RecruiterConfig,
  jobs: readonly { id: string; title: string }[],
  now: Date,
): Promise<FloorRow[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  const apps = recruiterClient(cfg, cfg.applicationServiceUrl);
  // One request per order, as the Pipeline page does. A failed order says so in its own row.
  const settled = await Promise.allSettled(
    jobs.map((j) => apps.recruiterApplications.listForJob(j.id)),
  );
  const byJob = Object.fromEntries(
    settled.map((r, i) => [jobs[i]!.id, r.status === 'fulfilled' ? r.value : null]),
  );
  const ids = [
    ...new Set(
      Object.values(byJob).flatMap((rows) => rows?.map((a) => a.candidateProfileId) ?? []),
    ),
  ].slice(0, 500);
  const names = new Map<string, string>();
  if (ids.length && cfg.candidateServiceUrl) {
    try {
      const res = await fetch(
        `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/candidates/summaries`,
        {
          method: 'POST',
          headers: { ...cfg.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids }),
          cache: 'no-store',
        },
      );
      if (res.ok) {
        for (const c of (await res.json()) as { id: string; fullName: string }[]) {
          names.set(c.id, c.fullName);
        }
      }
    } catch {
      // Without names the figures still show where people are.
    }
  }
  return buildFloor(jobs, byJob, names, now);
}

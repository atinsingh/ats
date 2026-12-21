import type { Job } from '@jobocate/api-sdk';

import { pickable, type PickableJob } from '../jobs/pick.ts';
import type { RecruiterConfig } from '../recruiter-config.ts';
import type { Requirement } from './evidence.ts';
import type { QueueRow, Stage } from './queue.ts';

/**
 * Server-side loader for the application review workspace (IATS-257). Every call carries the
 * signed-in person's identity; the services scope everything to their firm. Partial failures are
 * reported, never papered over with made-up data.
 */

/** Jobs offered before anyone types; the picker searches the rest. */
const RECENT_JOBS = 20;

export type WorkspaceData = {
  /** The newest jobs. */
  jobs: PickableJob[];
  job: PickableJob | null;
  requirements: Requirement[];
  requirementsDerived: boolean;
  rows: QueueRow[];
  /** Other applications by people in this queue, keyed by candidate id. */
  others: Record<string, Array<{ applicationId: string; jobId: string; jobTitle: string; stage: string }>>;
  problems: string[];
};

async function call<T>(cfg: RecruiterConfig, base: string | null, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  if (!base) throw new Error('not configured');
  const res = await fetch(`${base}${path}`, {
    method: init?.method ?? 'GET',
    headers: { ...cfg.headers, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

/** Services cap list bodies at 500 ids; larger queues are sent in chunks and merged. */
const CHUNK = 500;
const MAX_PAGES = 20;
function chunks<T>(xs: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += CHUNK) out.push(xs.slice(i, i + CHUNK));
  return out.length ? out : [[]];
}

async function allApplications(cfg: RecruiterConfig, jobId: string): Promise<{ apps: App[]; truncated: boolean }> {
  const seen = new Map<string, App>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await call<App[]>(cfg, cfg.applicationServiceUrl, `/api/v1/jobs/${encodeURIComponent(jobId)}/applications?limit=${CHUNK}&page=${page}`);
    for (const a of batch) seen.set(a.id, a);
    if (batch.length < CHUNK) return { apps: [...seen.values()], truncated: false };
  }
  return { apps: [...seen.values()], truncated: true };
}

type App = { id: string; jobId: string; candidateProfileId: string; status: Stage; appliedAt: string; version: number; resumeIdUsed: string | null };

export async function loadWorkspace(cfg: RecruiterConfig, jobId: string | null): Promise<WorkspaceData> {
  const problems: string[] = [];
  let jobs: PickableJob[] = [];
  try {
    const list = (query: string) =>
      call<Job[]>(cfg, cfg.jobServiceUrl, `/api/v1/jobs?limit=${RECENT_JOBS}${query}`);
    const open = await list('&status=PUBLISHED');
    jobs = (open.length ? open : await list('')).map(pickable);
  } catch {
    problems.push('Jobs could not be loaded.');
  }
  // A link can point at any job, not only the newest ones.
  const job = !jobId
    ? (jobs[0] ?? null)
    : (jobs.find((j) => j.id === jobId) ??
      (await call<Job>(cfg, cfg.jobServiceUrl, `/api/v1/jobs/${encodeURIComponent(jobId)}`).then(
        pickable,
        () => null,
      )));
  const empty: WorkspaceData = { jobs, job, requirements: [], requirementsDerived: false, rows: [], others: {}, problems };
  if (!job) return empty;

  const [appsR, reqR] = await Promise.allSettled([
    allApplications(cfg, job.id),
    call<{ derived: boolean; requirements: Requirement[] }>(cfg, cfg.jobServiceUrl, `/api/v1/jobs/${encodeURIComponent(job.id)}/requirements`),
  ]);
  if (appsR.status === 'rejected') {
    problems.push('Applications could not be loaded.');
    return empty;
  }
  const apps = appsR.value.apps;
  if (appsR.value.truncated) problems.push(`Showing the newest ${apps.length} applications; older ones are not in this list yet.`);
  let requirements: Requirement[] = [];
  let requirementsDerived = false;
  if (reqR.status === 'fulfilled') {
    requirements = reqR.value.requirements;
    requirementsDerived = reqR.value.derived;
  } else problems.push('Job requirements could not be loaded; evidence checks are off.');

  const candidateIds = [...new Set(apps.map((a) => a.candidateProfileId))];
  const appIds = apps.map((a) => a.id);
  type Summary = { id: string; fullName: string; city: string | null; resumeId: string | null; parserStatus: string | null };
  type Other = { id: string; jobId: string; candidateProfileId: string; status: string };
  const [namesR, sumR, othersR] = await Promise.allSettled([
    Promise.all(chunks(candidateIds).map((ids) => call<Summary[]>(cfg, cfg.candidateServiceUrl, '/api/v1/candidates/summaries', { method: 'POST', body: { ids } }))).then((r) => r.flat()),
    Promise.all(
      chunks(appIds).map((ids) =>
        call<Record<string, { verified: number; clarify: number; notShown: number }>>(cfg, cfg.applicationServiceUrl, '/api/v1/applications/requirement-checks/summary', { method: 'POST', body: { applicationIds: ids } }),
      ),
    ).then((r) => Object.assign({}, ...r) as Record<string, { verified: number; clarify: number; notShown: number }>),
    Promise.all(chunks(candidateIds).map((ids) => call<Other[]>(cfg, cfg.applicationServiceUrl, '/api/v1/applications/by-candidates', { method: 'POST', body: { candidateIds: ids } }))).then((r) => r.flat()),
  ]);
  const names = new Map((namesR.status === 'fulfilled' ? namesR.value : []).map((n) => [n.id, n]));
  if (namesR.status === 'rejected') problems.push('Names could not be loaded; people show by reference.');
  const sums = sumR.status === 'fulfilled' ? sumR.value : {};
  if (sumR.status === 'rejected') problems.push('Requirement progress could not be loaded; the progress column may be wrong.');
    const others: WorkspaceData['others'] = {};
  if (othersR.status === 'rejected') problems.push('Other applications by the same people could not be checked.');
  if (othersR.status === 'fulfilled') {
    const ids = [...new Set(othersR.value.map((o) => o.jobId))].filter((id) => id !== job.id);
    const titles = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const found = await call<Job[]>(cfg, cfg.jobServiceUrl, `/api/v1/jobs?limit=100&ids=${ids.slice(i, i + 100).join(',')}`).catch(() => []);
      for (const j of found) titles.set(j.id, j.title);
    }
    for (const o of othersR.value) {
      if (o.jobId === job.id) continue;
      (others[o.candidateProfileId] ??= []).push({ applicationId: o.id, jobId: o.jobId, jobTitle: titles.get(o.jobId) ?? 'Another job', stage: o.status });
    }
  }

  const rows: QueueRow[] = apps.map((a) => {
    const n = names.get(a.candidateProfileId);
    const s = sums[a.id];
    return {
      applicationId: a.id,
      candidateId: a.candidateProfileId,
      jobId: a.jobId,
      name: n?.fullName?.trim() || `Person ${a.candidateProfileId.slice(0, 6)}`,
      city: n?.city ?? null,
      stage: a.status,
      appliedAt: a.appliedAt,
      version: a.version ?? 0,
      resumeId: a.resumeIdUsed ?? n?.resumeId ?? null,
      parserStatus: n?.parserStatus ?? null,
      verified: s?.verified ?? 0,
      clarify: s?.clarify ?? 0,
      notShown: s?.notShown ?? 0,
      otherApplications: others[a.candidateProfileId]?.filter((o) => !['REJECTED', 'WITHDRAWN', 'EXPIRED', 'HIRED'].includes(o.stage)).length ?? 0,
    };
  });
  return { jobs, job, requirements, requirementsDerived, rows, others, problems };
}

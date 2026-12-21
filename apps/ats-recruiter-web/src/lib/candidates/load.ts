import type { ApplicationDetail, Job } from '@jobocate/api-sdk';

import type { RecruiterConfig } from '../recruiter-config';
import { recruiterClient } from '../submittals/names';
import { stageOf } from '../pipeline/summary';
import { buildPeople, type Person } from './workbench';

/** Newest open jobs offered before anyone types; the job picker searches the rest. */
const RECENT_JOBS = 20;
/** job-service answers for at most this many jobs per call. */
const JOB_BATCH = 100;

/** Newest people shown before anyone types. Everyone else is found by searching. */
const RECENT_PEOPLE = 200;
/** shortcut: people in play beyond this many appear once searched for, page them if a firm gets there. */
const IN_PLAY = 1000;
/** Ids travel in the address, which has a length limit. */
const ID_BATCH = 100;

/** candidate-service answers for at most this many people per call. */
const SUMMARY_BATCH = 500;

type Summary = {
  id: string;
  city: string | null;
  resumeId: string | null;
  parserStatus: string | null;
};

async function loadSummaries(cfg: RecruiterConfig, ids: string[]): Promise<Summary[]> {
  const batches = Array.from({ length: Math.ceil(ids.length / SUMMARY_BATCH) }, (_, i) =>
    ids.slice(i * SUMMARY_BATCH, (i + 1) * SUMMARY_BATCH),
  );
  const parts = await Promise.all(
    batches.map(async (batch) => {
      const res = await fetch(`${cfg.candidateServiceUrl}/api/v1/candidates/summaries`, {
        method: 'POST',
        headers: { ...cfg.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: batch }),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`summaries ${res.status}`);
      return (await res.json()) as Summary[];
    }),
  );
  return parts.flat();
}

async function loadApplications(cfg: RecruiterConfig): Promise<ApplicationDetail[]> {
  if (!cfg.applicationServiceUrl) throw new Error('application-service is not set');
  const res = await fetch(`${cfg.applicationServiceUrl}/api/v1/applications`, {
    headers: cfg.headers,
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`applications ${res.status}`);
  return (await res.json()) as ApplicationDetail[];
}

/** Titles of the open jobs these applications are on, however many jobs the firm has. */
async function loadOpenTitles(
  cfg: RecruiterConfig,
  apps: readonly ApplicationDetail[],
): Promise<Map<string, string>> {
  const ids = [...new Set(apps.filter((a) => stageOf(a.status)).map((a) => a.jobId))];
  const client = recruiterClient(cfg, cfg.jobServiceUrl!);
  const batches = Array.from({ length: Math.ceil(ids.length / JOB_BATCH) }, (_, i) =>
    ids.slice(i * JOB_BATCH, (i + 1) * JOB_BATCH),
  );
  const jobs = await Promise.all(
    batches.map((batch) =>
      client.jobs.listForRecruiter({ status: 'PUBLISHED', ids: batch, limit: JOB_BATCH }),
    ),
  );
  return new Map(jobs.flat().map((j) => [j.id, j.title]));
}

export interface PeopleAndJobs {
  /** The newest people, and everyone on an open order. */
  people: Person[];
  /** Everyone the firm holds, or null when it could not be counted. */
  total: number | null;
  /** The newest open jobs, or null when job-service did not answer. */
  jobs: Job[] | null;
}

/** Recent and in-play people with where they stand, and the newest open jobs. Null when people can't be read. */
export async function loadPeopleAndJobs(cfg: RecruiterConfig): Promise<PeopleAndJobs | null> {
  if (!cfg.candidateServiceUrl) return null;
  const candidates = recruiterClient(cfg, cfg.candidateServiceUrl).recruiterCandidates;
  const [newest, apps, jobs, count] = await Promise.allSettled([
    candidates.list({ limit: RECENT_PEOPLE }),
    loadApplications(cfg),
    cfg.jobServiceUrl
      ? recruiterClient(cfg, cfg.jobServiceUrl).jobs.listForRecruiter({
          status: 'PUBLISHED',
          limit: RECENT_JOBS,
        })
      : Promise.reject(new Error('job-service is not set')),
    candidates.count(),
  ]);
  if (newest.status === 'rejected') return null;
  const known = new Set(newest.value.map((c) => c.id));
  const inPlay = [
    ...new Set(
      (apps.status === 'fulfilled' ? apps.value : [])
        .filter((a) => stageOf(a.status) && !known.has(a.candidateProfileId))
        .map((a) => a.candidateProfileId),
    ),
  ].slice(0, IN_PLAY);
  const more = await Promise.all(
    Array.from({ length: Math.ceil(inPlay.length / ID_BATCH) }, (_, i) =>
      candidates.list({ ids: inPlay.slice(i * ID_BATCH, (i + 1) * ID_BATCH) }).catch(() => []),
    ),
  );
  const list = [...newest.value, ...more.flat()];
  // City and resume state are extra: without them the list still works and says "Not known".
  const [summaries, titles] = await Promise.all([
    loadSummaries(
      cfg,
      list.map((c) => c.id),
    ).catch(() => null),
    apps.status === 'fulfilled' && cfg.jobServiceUrl
      ? loadOpenTitles(cfg, apps.value).catch(() => null)
      : null,
  ]);
  return {
    people: buildPeople(
      list,
      summaries,
      apps.status === 'fulfilled' && titles ? apps.value : null,
      titles ?? new Map(),
    ),
    total: count.status === 'fulfilled' ? count.value.people : null,
    jobs: jobs.status === 'fulfilled' ? jobs.value : null,
  };
}

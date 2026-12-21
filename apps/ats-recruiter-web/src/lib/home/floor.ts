/**
 * The floor: every open order with the people on it, standing at their stage. It only shows where
 * people are; nothing here moves anyone. Pure, so it is unit-tested (test/floor.test.ts).
 */
import { STAGES, STALL_DAYS, type Stage } from '../pipeline/summary.ts';

/** People drawn per stage before the rest become "+3". */
export const MAX_FIGURES = 3;

export type FloorApp = {
  id: string;
  candidateProfileId: string;
  status: string;
  appliedAt: string;
  updatedAt?: string;
};

/** "review": nobody has looked yet. "quiet": no update for STALL_DAYS. Otherwise moving. */
export type FigureState = 'review' | 'moving' | 'quiet';

export type Figure = {
  applicationId: string;
  candidateId: string;
  name: string | null;
  state: FigureState;
};

export type FloorRow = {
  jobId: string;
  title: string;
  stages: Record<Stage, { shown: Figure[]; more: number }>;
  people: number;
  /** The applications for this order could not be loaded, so an empty row would mislead. */
  failed: boolean;
};

const stageOf = (status: string): Stage | null =>
  status === 'INTERVIEW_SCHEDULED' || status === 'INTERVIEWED'
    ? 'INTERVIEW'
    : (STAGES as readonly string[]).includes(status)
      ? (status as Stage)
      : null;

function stateOf(a: FloorApp, stage: Stage, now: Date): FigureState {
  const touched = Date.parse(a.updatedAt ?? a.appliedAt);
  if (stage !== 'HIRED' && touched <= now.getTime() - STALL_DAYS * 86_400_000) return 'quiet';
  return stage === 'APPLIED' ? 'review' : 'moving';
}

/** Busiest orders first. Rejected, withdrawn and expired applications are left out. */
export function buildFloor(
  jobs: readonly { id: string; title: string }[],
  appsByJob: Readonly<Record<string, readonly FloorApp[] | null>>,
  names: ReadonlyMap<string, string>,
  now: Date,
): FloorRow[] {
  const rows = jobs.map((job): FloorRow => {
    const all = Object.fromEntries(STAGES.map((s) => [s, [] as Figure[]])) as Record<
      Stage,
      Figure[]
    >;
    const apps = appsByJob[job.id];
    for (const a of apps ?? []) {
      const stage = stageOf(a.status);
      if (!stage) continue;
      all[stage].push({
        applicationId: a.id,
        candidateId: a.candidateProfileId,
        name: names.get(a.candidateProfileId) ?? null,
        state: stateOf(a, stage, now),
      });
    }
    return {
      jobId: job.id,
      title: job.title,
      people: STAGES.reduce((n, s) => n + all[s].length, 0),
      failed: apps === null,
      stages: Object.fromEntries(
        STAGES.map((s) => [
          s,
          { shown: all[s].slice(0, MAX_FIGURES), more: Math.max(0, all[s].length - MAX_FIGURES) },
        ]),
      ) as FloorRow['stages'],
    };
  });
  return rows.sort((a, b) => b.people - a.people || a.title.localeCompare(b.title));
}

export const FIGURE_TEXT: Record<FigureState, string> = {
  review: 'Waiting for review',
  moving: 'Moving',
  quiet: `No update in ${STALL_DAYS} days`,
};

import type { FitResult } from '../vault/vault.ts';

/**
 * Selection record for a bias audit (pain 9). One row per application: the Fit score the AI gave,
 * how far the person got, and the outcome a person decided. No names or contact details; the
 * candidate id lets an independent auditor join the firm's voluntary self-identification data to
 * work out selection rates and impact ratios. Insyght collects no demographic data itself.
 * Pure and unit-tested (test/selection-audit.test.ts).
 */

export type AuditApplication = {
  id: string;
  jobId: string;
  candidateProfileId: string;
  status: string;
  appliedAt: string;
  source?: string | null;
};

export type AuditJob = { id: string; title: string };

const REACHED_INTERVIEW = new Set(['INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'HIRED']);
/** Closed without being hired: the current status no longer says how far the person got. */
const CLOSED_UNKNOWN_STAGE = new Set(['REJECTED', 'WITHDRAWN', 'EXPIRED']);

/**
 * Whether the person reached interview. A rejected or withdrawn application may have been
 * interviewed first, and the status alone can't tell, so it says "unknown" rather than "no":
 * counting those as "no" would understate interview rates for exactly the people an audit checks.
 */
export function reachedInterview(status: string): 'yes' | 'no' | 'unknown' {
  if (REACHED_INTERVIEW.has(status)) return 'yes';
  if (CLOSED_UNKNOWN_STAGE.has(status)) return 'unknown';
  return 'no';
}
const OUTCOME: Record<string, string> = {
  HIRED: 'hired',
  REJECTED: 'not selected',
  WITHDRAWN: 'withdrew',
  EXPIRED: 'expired',
};

export const AUDIT_HEADER = [
  'job_id',
  'job_title',
  'application_id',
  'candidate_id',
  'applied_on',
  'source',
  'fit_score',
  'fit_band',
  'fit_confidence',
  'reached_interview',
  'stage',
  'outcome',
] as const;

/** Score bands an auditor can compare across groups. */
export function fitBand(score: number | null): string {
  if (score == null) return 'not scored';
  if (score >= 80) return '80-100';
  if (score >= 60) return '60-79';
  if (score >= 40) return '40-59';
  return '0-39';
}

export function auditRows(
  jobs: readonly AuditJob[],
  apps: readonly AuditApplication[],
  fitsByJob: ReadonlyMap<string, ReadonlyMap<string, FitResult>>,
): string[][] {
  const titles = new Map(jobs.map((j) => [j.id, j.title]));
  return [...apps]
    .sort((a, b) => a.jobId.localeCompare(b.jobId) || a.appliedAt.localeCompare(b.appliedAt) || a.id.localeCompare(b.id))
    .map((a) => {
      const f = fitsByJob.get(a.jobId)?.get(a.candidateProfileId);
      const scored = f && !f.missingInformation.some((m) => m.startsWith('Fit not measured')) ? f : null;
      return [
        a.jobId,
        titles.get(a.jobId) ?? '',
        a.id,
        a.candidateProfileId,
        a.appliedAt.slice(0, 10),
        a.source ?? '',
        scored ? String(scored.score) : '',
        fitBand(scored ? scored.score : null),
        scored ? scored.confidence : '',
        reachedInterview(a.status),
        a.status,
        OUTCOME[a.status] ?? 'open',
      ];
    });
}

/** One CSV cell: quoted when needed, and a leading = + - @ neutralised so spreadsheets don't run it. */
export function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return [AUDIT_HEADER, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Per-job numbers for the Jobs list: how many people are waiting for review, how many are still
 * in progress, when anything last happened, and how long the job has been open. Pure and
 * unit-tested (test/jobs-summary.test.ts).
 */

export interface AppLike {
  status: string;
  appliedAt: string;
  updatedAt?: string | null;
}

export interface JobStats {
  total: number;
  needsReview: number;
  inProgress: number;
  /** ISO time of the newest application or change, or null when there are none. */
  lastActivity: string | null;
}

const OPEN = new Set([
  'APPLIED',
  'SCREENING',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'INTERVIEWED',
  'OFFERED',
]);

export function jobStats(apps: readonly AppLike[]): JobStats {
  let needsReview = 0;
  let inProgress = 0;
  let last = 0;
  for (const a of apps) {
    if (a.status === 'APPLIED') needsReview++;
    if (OPEN.has(a.status)) inProgress++;
    for (const t of [a.appliedAt, a.updatedAt]) {
      const ms = t ? Date.parse(t) : NaN;
      if (Number.isFinite(ms) && ms > last) last = ms;
    }
  }
  return {
    total: apps.length,
    needsReview,
    inProgress,
    lastActivity: last ? new Date(last).toISOString() : null,
  };
}

/** "today", "yesterday", "3 days ago", "5 weeks ago". */
export function daysAgo(iso: string | null | undefined, now: Date): string {
  if (!iso) return '–';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '–';
  const days = Math.max(0, Math.floor((now.getTime() - ms) / 86_400_000));
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 21) return `${days} days ago`;
  return `${Math.floor(days / 7)} weeks ago`;
}

/** How long a job has been open: "12 days", "1 day", or "–" when it was never published. */
export function openFor(publishedAt: string | null | undefined, now: Date): string {
  if (!publishedAt) return '–';
  const ms = Date.parse(publishedAt);
  if (!Number.isFinite(ms)) return '–';
  const days = Math.max(0, Math.floor((now.getTime() - ms) / 86_400_000));
  if (days === 0) return 'since today';
  return days === 1 ? '1 day' : `${days} days`;
}

/** FULL_TIME → "Full time". */
export function employmentLabel(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Jobs with people waiting come first, most waiting first; then by title. */
export function byWaiting<T extends { title: string }>(
  rows: readonly T[],
  waiting: (r: T) => number,
): T[] {
  return [...rows].sort((a, b) => waiting(b) - waiting(a) || a.title.localeCompare(b.title));
}

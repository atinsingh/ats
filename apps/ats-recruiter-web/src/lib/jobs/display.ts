/**
 * How a job's fields read on recruiter screens, and the public apply link recruiters share.
 * Pure helpers, tested in test/job-display.test.ts.
 */

const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  CONTRACT_TO_HIRE: 'Contract to hire',
  TEMPORARY: 'Temporary',
  INTERNSHIP: 'Internship',
};

const REMOTE: Record<string, string> = {
  ONSITE: 'On site',
  HYBRID: 'Hybrid',
  REMOTE: 'Remote',
};

/** "CONTRACT_TO_HIRE" -> "Contract to hire". Unknown values are tidied rather than shown raw. */
function readable(map: Record<string, string>, v: string | null | undefined): string {
  if (!v) return '—';
  if (map[v]) return map[v];
  const words = v.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const SOURCE: Record<string, string> = {
  DIRECT: 'Direct',
  JOB_BOARD: 'Job board',
  IMPORT: 'Added by a recruiter',
  REFERRAL: 'Referral',
  APPLY_LINK: 'Apply link',
};

/** Where an application came from, in words. */
export const sourceLabel = (v: string | null | undefined) => readable(SOURCE, v);
export const employmentLabel = (v: string | null | undefined) => readable(EMPLOYMENT, v);
export const remoteLabel = (v: string | null | undefined) => readable(REMOTE, v);

/** A date as Canadian readers expect it, e.g. "Dec 4, 2026", in the firm's time zone. */
export function jobDate(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-CA', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

/**
 * The public apply link for a published job, or null when there is none to share: the job is not
 * published, or the portal address is not configured.
 */
export function applyLink(portalUrl: string | null | undefined, jobId: string, status: string): string | null {
  const base = portalUrl?.trim().replace(/\/+$/, '');
  if (!base || status !== 'PUBLISHED') return null;
  return `${base}/apply/${encodeURIComponent(jobId)}`;
}

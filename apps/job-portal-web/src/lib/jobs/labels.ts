/** Plain words for job fields, shared by the jobs list and the job page. Pure and unit-tested. */

const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  TEMPORARY: 'Temporary',
};
const REMOTE: Record<string, string> = {
  REMOTE_FIRST: 'Remote',
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
  ONSITE: 'On site',
};

const words = (v: string) => {
  const s = v.replaceAll('_', ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const employmentLabel = (v: string) => EMPLOYMENT[v] ?? words(v);
export const remoteLabel = (v: string) => REMOTE[v] ?? words(v);

/** "CA" to "Canada". Anything that is not a country code is shown as it is. */
export function countryLabel(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return code;
  return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase()) ?? code;
}

/** Dollars typed by a person ("80,000" or "$80000") to cents for the search, or null. */
export function dollarsToCents(raw: string | undefined): number | null {
  const n = Number((raw ?? '').replace(/[$,\s]/g, ''));
  return raw?.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** "CA$80,000 to CA$95,000", "From CA$80,000", or null when the job names no pay. */
export function salaryText(min: unknown, max: unknown, currency: unknown): string | null {
  const cents = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);
  const lo = cents(min);
  const hi = cents(max);
  if (lo === null && hi === null) return null;
  const code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : null;
  const money = (c: number) =>
    new Intl.NumberFormat('en-US', {
      maximumFractionDigits: 0,
      ...(code ? { style: 'currency', currency: code } : {}),
    }).format(c / 100);
  if (lo !== null && hi !== null) return lo === hi ? money(lo) : `${money(lo)} to ${money(hi)}`;
  return lo !== null ? `From ${money(lo)}` : `Up to ${money(hi!)}`;
}

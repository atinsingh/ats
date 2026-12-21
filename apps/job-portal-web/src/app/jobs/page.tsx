import Link from 'next/link';
import {
  JobocateHttpError,
  searchJobsGet,
  type JobSearchGetParams,
  type JobSearchResponse,
} from '@jobocate/api-sdk';
import {
  countryLabel,
  dollarsToCents,
  employmentLabel,
  remoteLabel,
  salaryText,
} from '../../lib/jobs/labels';
import { readPortalServerConfig } from '../../lib/portal-config';
import { ConfigMissingNotice, ErrorBanner } from '../../components/portal/ConfigMissingNotice';
import { FOCUS, PortalShell as Shell } from '../../components/portal/PortalShell';

type SearchParams = {
  q?: string;
  employment_type?: string;
  remote_policy?: string;
  country?: string;
  city?: string;
  skills?: string;
  /** Dollars, as a person types them. */
  salary_min?: string;
  /** Cents, from links made before the form asked for dollars. */
  salary_min_cents?: string;
  page?: string;
  size?: string;
  sort?: string;
};

export const dynamic = 'force-dynamic';

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const cfg = readPortalServerConfig();

  if (!cfg.searchGatewayUrl) {
    return (
      <Shell>
        <ConfigMissingNotice envName="SEARCH_GATEWAY_URL" example="http://localhost:7070" />
      </Shell>
    );
  }

  const params = toSearchParams(sp);
  let data: JobSearchResponse | null = null;
  let error: string | null = null;
  try {
    data = await searchJobsGet({ baseUrl: cfg.searchGatewayUrl, tenantId: cfg.tenantId }, params);
  } catch (e) {
    if (e instanceof JobocateHttpError) {
      error = `Search failed (${e.status})`;
    } else {
      error = e instanceof Error ? e.message : 'Search failed';
    }
  }

  return (
    <Shell band={<SearchForm sp={sp} />}>
      {error ? <ErrorBanner message={error} /> : null}
      {data && !error ? (
        <div className="grid gap-8 lg:grid-cols-[14rem_1fr]">
          <ResultList data={data} sp={sp} />
          <FacetSidebar data={data} sp={sp} />
        </div>
      ) : null}
    </Shell>
  );
}

const CONTROL =
  'min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-jobocate-ink placeholder:text-jobocate-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-jobocate-ink';

function SearchForm({ sp }: { sp: SearchParams }) {
  const more = Boolean(
    sp.employment_type || sp.remote_policy || sp.skills || sp.salary_min || sp.sort,
  );
  return (
    <>
      <h1 className="max-w-3xl text-balance text-[28px] font-semibold leading-9 tracking-[-0.017em]">
        Find work that fits you.
      </h1>
      <form className="mt-5" action="/jobs" method="get" role="search" aria-label="Jobs">
        {sp.country ? <input type="hidden" name="country" value={sp.country} /> : null}
        <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
          <Field
            id="q"
            label="Job title or keyword"
            defaultValue={sp.q}
            placeholder="Payroll, nurse, Java"
          />
          <Field id="city" label="City" defaultValue={sp.city} placeholder="Toronto" />
          <button
            type="submit"
            className={`min-h-12 rounded-full bg-jobocate-ink px-8 text-white transition-colors hover:bg-jobocate-actionHover ${FOCUS}`}
          >
            Search jobs
          </button>
        </div>
        <details open={more} className="mt-3">
          <summary
            className={`inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold ${FOCUS}`}
          >
            More filters
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              id="employment_type"
              label="Job type"
              defaultValue={sp.employment_type}
              options={[
                ['', 'Any'],
                ...['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'TEMPORARY'].map(
                  (v): [string, string] => [v, employmentLabel(v)],
                ),
              ]}
            />
            <Select
              id="remote_policy"
              label="Where you work"
              defaultValue={sp.remote_policy}
              options={[
                ['', 'Anywhere'],
                ...['REMOTE_FIRST', 'HYBRID', 'ONSITE'].map((v): [string, string] => [
                  v,
                  remoteLabel(v),
                ]),
              ]}
            />
            <Field
              id="skills"
              label="Skills, separated by commas"
              defaultValue={sp.skills}
              placeholder="Excel, ADP"
            />
            <Field
              id="salary_min"
              label="Lowest salary, per year"
              defaultValue={sp.salary_min}
              placeholder="$60,000"
              inputMode="numeric"
            />
            <Select
              id="sort"
              label="Sort by"
              defaultValue={sp.sort}
              options={[
                ['', 'Best match'],
                ['recency', 'Newest'],
                ['salary_desc', 'Highest salary'],
                ['salary_asc', 'Lowest salary'],
              ]}
            />
          </div>
        </details>
      </form>
    </>
  );
}

function Field({
  id,
  label,
  defaultValue,
  placeholder,
  inputMode,
}: {
  id: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  inputMode?: 'numeric' | 'text';
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={id}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        inputMode={inputMode}
        className={CONTROL}
      />
    </div>
  );
}

function Select({
  id,
  label,
  defaultValue,
  options,
}: {
  id: string;
  label: string;
  defaultValue?: string;
  options: [value: string, label: string][];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select id={id} name={id} defaultValue={defaultValue ?? ''} className={CONTROL}>
        {options.map(([v, l]) => (
          <option key={`${id}-${v}`} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The same search with one filter set, or removed when the value is null. Always back to page 1. */
function hrefWith(sp: SearchParams, param: keyof SearchParams, value: string | null): string {
  const next: SearchParams = { ...sp, [param]: value ?? undefined };
  delete next.page;
  const qs = new URLSearchParams(
    Object.entries(next).filter(([, v]) => v != null && v !== '') as [string, string][],
  ).toString();
  return qs ? `/jobs?${qs}` : '/jobs';
}

const FACETS: {
  key: 'city' | 'employment_type' | 'remote_policy' | 'skills' | 'country';
  title: string;
  label: (v: string) => string;
}[] = [
  { key: 'city', title: 'City', label: (v) => v },
  { key: 'employment_type', title: 'Job type', label: employmentLabel },
  { key: 'remote_policy', title: 'Where you work', label: remoteLabel },
  { key: 'skills', title: 'Skills', label: (v) => v },
  { key: 'country', title: 'Country', label: countryLabel },
];

function FacetSidebar({ data, sp }: { data: JobSearchResponse; sp: SearchParams }) {
  // A filter with one value that is not in use narrows nothing, so it is left out.
  const groups = FACETS.map((f) => ({
    ...f,
    buckets: (data.facets[f.key] ?? []).filter((b) => b.value),
  })).filter((f) => f.buckets.length > 1 || (sp[f.key] && f.buckets.length));
  if (!groups.length) return null;
  return (
    <aside aria-label="Narrow the results" className="flex flex-col gap-6 lg:order-first">
      {groups.map((g) => (
        <section key={g.key}>
          <h2 className="text-sm font-bold">{g.title}</h2>
          <ul className="mt-1">
            {g.buckets.slice(0, 8).map((b) => {
              const on = sp[g.key]?.toLowerCase() === b.value.toLowerCase();
              return (
                <li key={b.value}>
                  <Link
                    href={hrefWith(sp, g.key, on ? null : b.value)}
                    aria-current={on ? 'true' : undefined}
                    className={`-mx-2 flex min-h-9 items-center justify-between gap-2 rounded-md px-2 text-sm hover:bg-jobocate-line ${
                      on ? 'bg-jobocate-line font-bold' : ''
                    }`}
                  >
                    <span className="truncate">{g.label(b.value)}</span>
                    {on ? (
                      <span className="text-jobocate-muted">
                        Remove<span className="sr-only"> this filter</span>
                      </span>
                    ) : (
                      <span className="tabular-nums text-jobocate-muted">{b.count}</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </aside>
  );
}

function ResultList({ data, sp }: { data: JobSearchResponse; sp: SearchParams }) {
  // The gateway sends null, not an empty list, when nothing matches.
  const hits = data.hits ?? [];
  const total = data.total.value;
  return (
    <section aria-labelledby="results-title" className="min-w-0 lg:col-start-2">
      <h2 id="results-title" className="text-xl font-bold">
        {total === 0
          ? 'No open jobs match that search'
          : `${total.toLocaleString('en-US')}${data.total.relation === 'gte' ? '+' : ''} open ${total === 1 ? 'job' : 'jobs'}`}
      </h2>
      {hits.length === 0 ? (
        <p className="mt-2 text-jobocate-muted">
          Try a shorter keyword or fewer filters, or{' '}
          <Link
            href="/jobs"
            className="font-semibold text-jobocate-action underline underline-offset-4"
          >
            see every open job
          </Link>
          .
        </p>
      ) : (
        <ul className="mt-4 overflow-hidden rounded-xl shadow-sm" role="list">
          {hits.map((hit) => {
            const doc = hit.document;
            const id = String(doc.job_id ?? hit.id);
            const company = doc.company_name ? String(doc.company_name) : '';
            const loc = doc.location ? String(doc.location) : composeLocation(doc);
            const pay = salaryText(doc.salary_min_cents, doc.salary_max_cents, doc.currency);
            const terms = [
              doc.employment_type ? employmentLabel(String(doc.employment_type)) : '',
              doc.remote_policy ? remoteLabel(String(doc.remote_policy)) : '',
            ].filter(Boolean);
            return (
              <li key={id} className="border-b border-jobocate-line last:border-b-0">
                <Link
                  href={`/jobs/${id}`}
                  className="group grid gap-x-6 gap-y-1 px-5 py-5 transition-colors hover:bg-jobocate-soft focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-jobocate-action sm:grid-cols-[1fr_auto] sm:items-center sm:px-6"
                >
                  <span className="min-w-0">
                    <span className="block text-lg font-bold leading-snug group-hover:underline">
                      {String(doc.title ?? 'Untitled job')}
                    </span>
                    <span className="block text-jobocate-muted">
                      {[company, loc].filter(Boolean).join(', ')}
                    </span>
                  </span>
                  <span className="text-sm sm:text-right">
                    {pay ? <span className="block font-bold">{pay}</span> : null}
                    <span className="block text-jobocate-muted">{terms.join(', ')}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination data={data} sp={sp} />
    </section>
  );
}

function Pagination({ data, sp }: { data: JobSearchResponse; sp: SearchParams }) {
  const page = data.page ?? 1;
  const size = data.size ?? 25;
  const hasPrev = page > 1;
  const hasNext = (data.hits ?? []).length === size;
  if (!hasPrev && !hasNext) return null;

  function withPage(p: number) {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(sp)) {
      if (v != null && v !== '') next[k] = v;
    }
    next.page = String(p);
    return `/jobs?${new URLSearchParams(next).toString()}`;
  }

  const link = 'flex min-h-11 items-center font-semibold text-jobocate-action hover:underline';
  return (
    <nav
      className="mt-4 flex items-center justify-between gap-2 text-sm"
      aria-label="Results pages"
    >
      {hasPrev ? (
        <Link href={withPage(page - 1)} className={link}>
          Previous page
        </Link>
      ) : (
        <span />
      )}
      <span className="text-jobocate-muted">Page {page}</span>
      {hasNext ? (
        <Link href={withPage(page + 1)} className={link}>
          Next page
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function composeLocation(doc: Record<string, unknown>): string {
  const parts = [doc.city, doc.region, doc.country].filter(
    (v) => typeof v === 'string' && v.length > 0,
  );
  return parts.join(', ');
}

function toSearchParams(sp: SearchParams): JobSearchGetParams {
  const out: JobSearchGetParams = {};
  if (sp.q) out.q = sp.q;
  if (sp.employment_type) out.employment_type = sp.employment_type;
  if (sp.remote_policy) out.remote_policy = sp.remote_policy;
  if (sp.country) out.country = sp.country;
  if (sp.city) out.city = sp.city;
  if (sp.skills)
    out.skills = sp.skills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const dollars = dollarsToCents(sp.salary_min);
  if (dollars !== null) {
    out.salary_min_cents = dollars;
  } else if (sp.salary_min_cents) {
    const n = Number(sp.salary_min_cents);
    if (Number.isFinite(n) && n >= 0) out.salary_min_cents = n;
  }
  if (sp.page) {
    const n = Number(sp.page);
    if (Number.isFinite(n) && n >= 1) out.page = n;
  }
  if (sp.size) {
    const n = Number(sp.size);
    if (Number.isFinite(n) && n >= 1) out.size = n;
  }
  if (sp.sort && ['relevance', 'recency', 'salary_asc', 'salary_desc'].includes(sp.sort)) {
    out.sort = sp.sort as JobSearchGetParams['sort'];
  }
  return out;
}

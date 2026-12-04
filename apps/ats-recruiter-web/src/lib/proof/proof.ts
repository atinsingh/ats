/**
 * "Prove it on our placements" (IATS-234). Builds ranking backtest cases from the firm's own past
 * placements: one case per job, the job's skills as must-haves, the vault as it stood when the job
 * opened, and the people the firm placed. Pure: no value imports, so node --test loads it directly.
 */

export type ProofPlacement = { jobId: string; candidateProfileId: string; startDate: string };
export type ProofJob = {
  id: string;
  title: string;
  skills?: string[] | null;
  experienceMinYears?: number | null;
  publishedAt?: string | null;
};

export type BacktestCase = {
  label: string;
  asOf: string;
  requirements: { required: string[]; niceToHave: string[]; minYears: number | null };
  placedCandidateIds: string[];
};

export type ProofSkip = { jobId: string; reason: string };

/** The service accepts at most this many cases and placed people per case. */
export const MAX_CASES = 200;
export const MAX_PLACED = 20;

export function buildCases(
  placements: readonly ProofPlacement[],
  jobs: ReadonlyMap<string, ProofJob>,
): { cases: BacktestCase[]; skipped: ProofSkip[] } {
  const byJob = new Map<string, ProofPlacement[]>();
  for (const p of placements) byJob.set(p.jobId, [...(byJob.get(p.jobId) ?? []), p]);

  // Newest orders first, so the most recent work is tested when there are more than the limit.
  const ordered = [...byJob].sort(([, a], [, b]) => latestStart(b).localeCompare(latestStart(a)));
  const cases: BacktestCase[] = [];
  const skipped: ProofSkip[] = [];
  for (const [jobId, rows] of ordered) {
    const job = jobs.get(jobId);
    if (!job) {
      skipped.push({ jobId, reason: 'The job could not be loaded.' });
      continue;
    }
    const seen = new Set<string>();
    const required = (job.skills ?? [])
      .map((s) => s.trim())
      .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
    if (required.length === 0) {
      skipped.push({ jobId, reason: `${job.title} has no skills listed, so there is nothing to rank on.` });
      continue;
    }
    if (cases.length >= MAX_CASES) {
      skipped.push({ jobId, reason: `Only the newest ${MAX_CASES} orders are tested at once.` });
      continue;
    }
    // The vault as it stood when the order opened. Without a publish date, the earliest start
    // date is the latest moment the order was certainly open.
    // Never later than the first start date either: a job republished after the placement gets a
    // new publish date, and using it would let resumes added after the hire leak into the test.
    const earliestStart = `${rows.map((r) => r.startDate).sort()[0]!.slice(0, 10)}T00:00:00Z`;
    const asOf =
      job.publishedAt && Date.parse(job.publishedAt) < Date.parse(earliestStart) ? job.publishedAt : earliestStart;
    cases.push({
      label: job.title,
      asOf,
      requirements: { required, niceToHave: [], minYears: job.experienceMinYears ?? null },
      placedCandidateIds: [...new Set(rows.map((r) => r.candidateProfileId))].slice(0, MAX_PLACED),
    });
  }
  return { cases, skipped };
}

function latestStart(rows: readonly ProofPlacement[]): string {
  return rows.map((r) => r.startDate).sort().at(-1) ?? '';
}

export type MethodSummary = { hitsAtK: number; hitRateAtK: number; mrr: number };
export type ProofSummary = {
  cases: number;
  k: number;
  fit: MethodSummary;
  keyword: MethodSummary;
  fitWins: number;
  keywordWins: number;
  ties: number;
  casesWithNoPlacedInVault: number;
};
export type ProofCase = {
  label: string;
  vaultSize: number;
  bestFitRank: number | null;
  bestKeywordRank: number | null;
  winner: 'FIT' | 'KEYWORD' | 'TIE' | 'NEITHER';
};
export type ProofReport = { summary: ProofSummary; cases: ProofCase[]; note: string };

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** The one sentence a firm owner reads first. Honest when the test is too small or Fit loses. */
export function headline(s: ProofSummary): string {
  const tested = s.cases - s.casesWithNoPlacedInVault;
  if (tested <= 0) {
    return 'None of the people you placed were in your database when their order opened, so there is nothing to compare yet.';
  }
  const fit = `Fit put the person you placed in its top ${s.k} for ${s.fit.hitsAtK} of ${tested} orders (${pct(s.fit.hitsAtK / tested)})`;
  const kw = `a newest-first keyword search did for ${s.keyword.hitsAtK} (${pct(s.keyword.hitsAtK / tested)})`;
  return `${fit}; ${kw}.`;
}

export function caveats(s: ProofSummary): string[] {
  const out: string[] = [];
  const tested = s.cases - s.casesWithNoPlacedInVault;
  if (tested > 0 && tested < 20) {
    out.push(`Only ${tested} ${tested === 1 ? 'order' : 'orders'} could be tested. Treat this as a first look, not proof; 20 or more gives a fairer picture.`);
  }
  if (s.casesWithNoPlacedInVault > 0) {
    out.push(`${s.casesWithNoPlacedInVault} ${s.casesWithNoPlacedInVault === 1 ? 'order was' : 'orders were'} left out because the person placed was not in your database at the time (sourced elsewhere).`);
  }
  if (tested > 0 && s.keyword.hitsAtK > s.fit.hitsAtK) {
    out.push('Keyword search did better than Fit on these orders. Please tell us: that is exactly what this test is for.');
  }
  return out;
}

export function rankText(rank: number | null): string {
  return rank == null ? 'Not found' : `#${rank}`;
}

export function proofFailureMessage(status: number): string {
  if (status === 401 || status === 403) return 'You are signed out or not allowed to run this test.';
  if (status === 422) return 'The test could not be run on these placements.';
  return 'The test could not be run. Try again in a moment.';
}

import Link from 'next/link';
import type { Job, PlacementRecord } from '@jobocate/api-sdk';
import { ErrorBanner, MissingConfig, RecruiterShell } from '../../../../components/RecruiterShell';
import {
  buildCases,
  caveats,
  headline,
  proofFailureMessage,
  rankText,
  type ProofJob,
  type ProofReport,
  type ProofSkip,
} from '../../../../lib/proof/proof';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { recruiterClient } from '../../../../lib/submittals/names';

export const dynamic = 'force-dynamic';

const WINNER: Record<ProofReport['cases'][number]['winner'], string> = {
  FIT: 'Fit',
  KEYWORD: 'Keyword search',
  TIE: 'Tie',
  NEITHER: 'Neither',
};

const back = (
  <Link
    href="/recruiter/reports"
    className="rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
  >
    All reports
  </Link>
);

/**
 * IATS-234: replay the firm's own past placements. For each order, where would Fit have ranked the
 * person the firm placed, using only the resumes the firm had when the order opened, compared with
 * a newest-first keyword search. Read-only and advisory; every run is audited.
 */
export default async function RankingProofPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string }>;
}) {
  const { run } = await searchParams;
  const cfg = await readRecruiterConfig();
  const title = 'Ranking proof on your placements';
  const subtitle = 'Would Fit have found the people you placed? Tested on your own past orders.';

  if (!cfg.candidateServiceUrl || !cfg.applicationServiceUrl || !cfg.jobServiceUrl) {
    return (
      <RecruiterShell hideNewJob title={title} subtitle={subtitle} actions={back}>
        <MissingConfig envName="NEXT_PUBLIC_CANDIDATE_SERVICE_URL, NEXT_PUBLIC_APPLICATION_SERVICE_URL and NEXT_PUBLIC_JOB_SERVICE_URL" />
      </RecruiterShell>
    );
  }

  let report: ProofReport | null = null;
  let skipped: ProofSkip[] = [];
  let problem = '';
  let tested = 0;
  if (run === '1') {
    try {
      const placements: PlacementRecord[] = await recruiterClient(
        cfg,
        cfg.applicationServiceUrl,
      ).placements.list(500);
      const jobsApi = recruiterClient(cfg, cfg.jobServiceUrl);
      const jobs = new Map<string, ProofJob>();
      await Promise.all(
        [...new Set(placements.map((p) => p.jobId))].map(async (id) => {
          const job: Job | null = await jobsApi.jobs.get(id).catch(() => null);
          if (job) jobs.set(id, job);
        }),
      );
      const built = buildCases(placements, jobs);
      skipped = built.skipped;
      tested = built.cases.length;
      if (built.cases.length === 0) {
        problem =
          placements.length === 0
            ? 'There are no placements recorded yet. Record or import past placements, then run the test.'
            : 'None of your placements could be turned into a test. See the reasons below.';
      } else {
        const res = await fetch(
          `${cfg.candidateServiceUrl.replace(/\/$/, '')}/api/v1/fit/backtest`,
          {
            method: 'POST',
            headers: { ...cfg.headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ cases: built.cases }),
            cache: 'no-store',
          },
        );
        if (res.ok) report = (await res.json()) as ProofReport;
        else problem = proofFailureMessage(res.status);
      }
    } catch {
      problem = proofFailureMessage(0);
    }
  }

  return (
    <RecruiterShell hideNewJob title={title} subtitle={subtitle} actions={back}>
      <section className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-card sm:p-6">
        <p className="text-sm text-muted-foreground">
          For each past order with a placement, we take the job&apos;s skills as must-haves and rank
          only the resumes you had when the order opened. Then we look for the person you placed,
          under Fit and under a newest-first keyword search. Nothing is changed, and nobody is
          contacted.
        </p>
        <div>
          <Link
            href="/recruiter/reports/ranking-proof?run=1"
            className="inline-block rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            {report ? 'Run again' : 'Run the test on my placements'}
          </Link>
        </div>
      </section>

      {problem ? (
        <div className="mt-6">
          <ErrorBanner message={problem} />
        </div>
      ) : null}

      {report ? (
        <section className="mt-6 flex flex-col gap-4" aria-labelledby="proof-result">
          <h2 id="proof-result" className="font-display text-[22px] leading-7">
            {headline(report.summary)}
          </h2>
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {caveats(report.summary).map((c) => (
              <li key={c}>{c}</li>
            ))}
            <li>{report.note}</li>
          </ul>
          <div className="overflow-x-auto rounded-xl bg-card shadow-card">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-caption text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Order</th>
                  <th className="px-4 py-2 font-medium">People then</th>
                  <th className="px-4 py-2 font-medium">Fit rank</th>
                  <th className="px-4 py-2 font-medium">Keyword rank</th>
                  <th className="px-4 py-2 font-medium">Better</th>
                </tr>
              </thead>
              <tbody>
                {report.cases.map((c, i) => (
                  <tr key={`${c.label}-${i}`} className="border-t border-border">
                    <td className="px-4 py-2">{c.label}</td>
                    <td className="px-4 py-2 tabular-nums">{c.vaultSize}</td>
                    <td className="px-4 py-2 tabular-nums">{rankText(c.bestFitRank)}</td>
                    <td className="px-4 py-2 tabular-nums">{rankText(c.bestKeywordRank)}</td>
                    <td className="px-4 py-2">{WINNER[c.winner]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {skipped.length > 0 ? (
        <section className="mt-6 text-sm text-muted-foreground">
          <p className="font-semibold text-foreground">
            {skipped.length} of {skipped.length + tested}{' '}
            {skipped.length + tested === 1 ? 'order was' : 'orders were'} not tested
          </p>
          <ul className="mt-1 list-disc pl-5">
            {[...new Set(skipped.map((s) => s.reason))].map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </RecruiterShell>
  );
}

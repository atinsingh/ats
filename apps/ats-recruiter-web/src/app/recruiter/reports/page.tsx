import Link from 'next/link';
import { RecruiterShell } from '../../../components/RecruiterShell';
import { ReportsBoard } from '../../../components/reports/ReportsBoard';
import { readRecruiterConfig, type RecruiterConfig } from '../../../lib/recruiter-config';
import { toReport, type LiveReport } from '../../../lib/reports/live';
import { agentRows, funnelSteps, sourceRows } from '../../../lib/reports/reports';
import {
  representativeAgents,
  representativeFunnel,
  representativeSources,
} from '../../../lib/reports/representative';
import { loadColleagueNames } from '../../../lib/colleagues/names';
import { localDay } from '../../../lib/interviews/interviews';
import {
  HOURS_PER_WEEK,
  WINDOW_DAYS,
  formatMoney,
  recruiterGp,
  type RecruiterGp,
} from '../../../lib/reports/desk-gp';
import { recruiterClient } from '../../../lib/submittals/names';
import { Button } from '@jobocate/ui';

export const dynamic = 'force-dynamic';

const DAYS = 90;

/** The tenant's real desk report, or null when application-service can't be reached. */
async function loadReport(cfg: RecruiterConfig): Promise<LiveReport | null> {
  if (!cfg.applicationServiceUrl) return null;
  try {
    return toReport(await recruiterClient(cfg, cfg.applicationServiceUrl).reports.desk(DAYS));
  } catch {
    return null;
  }
}

/** Representative firm setting until firm settings exist (same as Placements). */
const FIRM_TIME_ZONE = 'America/Toronto';

/** Gross profit per recruiter from real placements and submittals; null when unreachable. */
async function loadGp(cfg: RecruiterConfig): Promise<RecruiterGp[] | null> {
  if (!cfg.applicationServiceUrl) return null;
  const api = recruiterClient(cfg, cfg.applicationServiceUrl);
  try {
    const [placements, submittals, names] = await Promise.all([
      api.placements.list(500),
      api.submittals.list({ limit: 500 }),
      loadColleagueNames(cfg),
    ]);
    return recruiterGp(placements, submittals, names, localDay(new Date(), FIRM_TIME_ZONE));
  } catch {
    return null;
  }
}

export default async function ReportsPage() {
  // Real counts whenever application-service answers; otherwise labelled representative data.
  const cfg = await readRecruiterConfig();
  const [live, gp] = await Promise.all([loadReport(cfg), loadGp(cfg)]);
  const data = live ?? {
    funnel: representativeFunnel(),
    sources: representativeSources(),
    agents: representativeAgents(),
  };
  return (
    <RecruiterShell
      title="Reports"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/recruiter/reports/ranking-proof">Ranking proof</Link>
          </Button>
          <Button asChild variant="outline">
            <a
              href="/recruiter/reports/selection-export"
              download
              title="One row per application: the Fit score, how far the person got and the outcome a person decided. No names. For a bias audit."
            >
              Bias-audit export
            </a>
          </Button>
          <Button asChild>
            <Link href="/recruiter/reports/database-health">Database health</Link>
          </Button>
        </div>
      }
      subtitle="Your desk over the last 90 days: the funnel, where starts came from, and how often you overrule the agents."
    >
      <ReportsBoard
        funnel={funnelSteps(data.funnel)}
        sources={sourceRows(data.sources)}
        agents={agentRows(data.agents)}
        representative={live === null}
      />
      {gp && gp.length ? (
        <section
          aria-labelledby="gp-heading"
          tabIndex={0}
          className="mt-6 overflow-x-auto rounded-xl bg-card p-4 shadow-card"
        >
          <h2 id="gp-heading" className="text-base font-semibold">
            Gross profit per recruiter
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Weekly gross profit of the people each recruiter has on assignment today, at{' '}
            {HOURS_PER_WEEK} hours a week before burden, with their starts and submittals over the
            last {WINDOW_DAYS} days.
          </p>
          <table className="mt-3 w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-caption text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Recruiter
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  On assignment
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Weekly gross profit
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Starts
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">
                  Submittals
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {gp.map((r) => (
                <tr key={r.userId ?? 'none'}>
                  <th scope="row" className="py-2 pr-3 text-left font-medium">
                    {r.name}
                  </th>
                  <td className="px-3 py-2 text-right">{r.onAssignment}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.weeklyGp)}</td>
                  <td className="px-3 py-2 text-right">{r.starts}</td>
                  <td className="py-2 pl-3 text-right">{r.submittals}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </RecruiterShell>
  );
}

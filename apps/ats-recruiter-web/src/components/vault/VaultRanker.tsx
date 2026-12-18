'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  Card,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jobocate/ui';
import {
  addSkill,
  canRank,
  confidenceText,
  rankFailureMessage,
  toRequirements,
  trustText,
  yearsText,
  type FitResult,
  type Ranking,
  type SkillChoice,
  type SkillRow,
} from '../../lib/vault/vault';
import type { AssignmentNote } from '../../lib/vault/assignment';
import { addOutcome, type AddOutcome } from '../../lib/vault/add-to-job';

const CHOICES: { value: SkillChoice; label: string }[] = [
  { value: 'must', label: 'Must have' },
  { value: 'nice', label: 'Nice to have' },
  { value: 'off', label: 'Off' },
];

const TONE: Record<'danger' | 'warning' | 'muted' | 'ok', string> = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  muted: 'bg-muted text-muted-foreground',
  ok: 'bg-success-soft text-success',
};

/**
 * Rank the firm's own database for one order. The order's skills come in as must-haves; the
 * recruiter adjusts them and runs the ranking. Every result shows why. There are no reject or
 * contact actions here: the ranking is a suggestion.
 */
export function VaultRanker({
  candidateServiceUrl,
  tenantId,
  userId,
  initial,
  initialMinYears,
  assignments = {},
  applicationServiceUrl = null,
  jobId = null,
}: {
  candidateServiceUrl: string | null;
  /** Same-origin application-service address, for "Add to this job". */
  applicationServiceUrl?: string | null;
  jobId?: string | null;
  tenantId: string;
  userId: string;
  initial: SkillRow[];
  initialMinYears: number | null;
  assignments?: Record<string, AssignmentNote>;
}) {
  const [rows, setRows] = useState<SkillRow[]>(initial);
  const [draft, setDraft] = useState('');
  const [minYears, setMinYears] = useState(initialMinYears == null ? '' : String(initialMinYears));
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState('');
  const [ranking, setRanking] = useState<Ranking | null>(null);

  const req = toRequirements(rows, minYears);

  async function run() {
    setProblem('');
    if (!candidateServiceUrl) {
      setProblem('The candidate service address is not set (NEXT_PUBLIC_CANDIDATE_SERVICE_URL).');
      return;
    }
    setRunning(true);
    try {
      const res = await fetch(`${candidateServiceUrl.replace(/\/$/, '')}/api/v1/fit/rank`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Jobocate-Tenant-Id': tenantId,
          'X-Jobocate-User-Id': userId,
        },
        body: JSON.stringify(req),
      });
      if (!res.ok) {
        setProblem(rankFailureMessage(res.status));
        return;
      }
      setRanking((await res.json()) as Ranking);
    } catch {
      setProblem(rankFailureMessage(0));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card asChild>
        <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="vault-order">
          <h2 id="vault-order" className="font-display text-[22px] leading-7">
            What this order needs
          </h2>
          <p className="text-sm text-muted-foreground">
            We start from the job&apos;s skills. Mark each as a must-have or nice-to-have, or turn
            it off.
          </p>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              This job has no skills yet. Add the ones that matter below.
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {rows.map((r, i) => (
                <li key={r.skill} className="flex min-w-0 items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={r.skill}>
                    {r.skill}
                  </span>
                  <Select
                    value={r.choice}
                    onValueChange={(v) => {
                      const next = [...rows];
                      next[i] = { ...r, choice: v as SkillChoice };
                      setRows(next);
                    }}
                  >
                    <SelectTrigger aria-label={`${r.skill} requirement`} className="max-w-[10rem]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CHOICES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_12rem]">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-semibold">Add a skill</span>
              <Input
                value={draft}
                maxLength={64}
                placeholder="For example, Kubernetes"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setRows(addSkill(rows, draft));
                    setDraft('');
                  }
                }}
              />
            </label>
            <div className="flex items-end">
              <Button
                variant="secondary"
                onClick={() => {
                  setRows(addSkill(rows, draft));
                  setDraft('');
                }}
              >
                Add
              </Button>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-semibold">Minimum years</span>
              <Input
                inputMode="decimal"
                value={minYears}
                placeholder="Any"
                onChange={(e) => setMinYears(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={run} disabled={!canRank(req) || running}>
              {running ? 'Ranking…' : 'Rank my database'}
            </Button>
            {problem ? (
              <p role="alert" className="text-sm text-danger">
                {problem}
              </p>
            ) : null}
          </div>
        </section>
      </Card>

      {ranking ? (
        <Results
          ranking={ranking}
          minYears={req.minYears}
          assignments={assignments}
          add={
            applicationServiceUrl && jobId
              ? { base: applicationServiceUrl, jobId, tenantId, userId }
              : null
          }
        />
      ) : null}
    </div>
  );
}

type AddTarget = { base: string; jobId: string; tenantId: string; userId: string };

function Results({
  ranking,
  minYears,
  assignments,
  add,
}: {
  ranking: Ranking;
  minYears: number | null;
  assignments: Record<string, AssignmentNote>;
  add: AddTarget | null;
}) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="vault-results">
      <div className="flex flex-col gap-1">
        <h2 id="vault-results" className="font-display text-[22px] leading-7">
          {ranking.results.length === 0
            ? 'Nobody in your database matches yet'
            : `Best matches in your database`}
        </h2>
        <p className="text-sm text-muted-foreground">{ranking.note}</p>
        {ranking.notScoredUnreadable > 0 ? (
          <p className="text-sm text-warning">
            {ranking.notScoredUnreadable}{' '}
            {ranking.notScoredUnreadable === 1 ? 'person has' : 'people have'} no readable resume,
            so they could not be scored.
          </p>
        ) : null}
      </div>
      <ol className="flex flex-col gap-3">
        {ranking.results.map((r, i) => (
          <ResultCard
            key={r.candidateProfileId}
            rank={i + 1}
            r={r}
            minYears={minYears}
            assignment={assignments[r.candidateProfileId]}
            add={add}
          />
        ))}
      </ol>
    </section>
  );
}

function ResultCard({
  rank,
  r,
  minYears,
  assignment,
  add,
}: {
  rank: number;
  r: FitResult;
  minYears: number | null;
  assignment?: AssignmentNote;
  add: AddTarget | null;
}) {
  const [adding, setAdding] = useState(false);
  const [outcome, setOutcome] = useState<AddOutcome | null>(null);
  async function addToJob() {
    if (!add) return;
    setAdding(true);
    try {
      const res = await fetch(`${add.base.replace(/\/$/, '')}/api/v1/applications`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Jobocate-Tenant-Id': add.tenantId,
          'X-Jobocate-User-Id': add.userId,
        },
        body: JSON.stringify({
          jobId: add.jobId,
          candidateProfileId: r.candidateProfileId,
          source: 'IMPORT',
        }),
      });
      setOutcome(addOutcome(res.status, await res.text()));
    } catch {
      setOutcome(addOutcome(0, ''));
    } finally {
      setAdding(false);
    }
  }
  const trust = trustText(r.trustLevel);
  const years = yearsText(r.years, minYears);
  return (
    <Card asChild>
      <li className="flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm text-muted-foreground">#{rank}</span>
          <Link
            href={`/recruiter/candidates/${r.candidateProfileId}`}
            className="min-w-0 flex-1 truncate font-semibold text-foreground hover:underline"
          >
            {r.fullName}
          </Link>
          <span
            className="text-lg font-semibold tabular-nums"
            aria-label={`Fit score ${r.score} of 100`}
          >
            {r.score}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-primary" style={{ width: `${r.score}%` }} />
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-full bg-muted px-2.5 py-1 text-foreground">
            {confidenceText(r.confidence)}
          </span>
          <span className={`rounded-full px-2.5 py-1 ${TONE[trust.tone]}`}>{trust.label}</span>
          {years ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-foreground">{years}</span>
          ) : null}
          {assignment ? (
            <span className={`rounded-full px-2.5 py-1 ${TONE[assignment.tone]}`}>
              {assignment.label}
            </span>
          ) : null}
        </div>
        {r.matched.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">
              Has {r.matched.map((m) => m.skill).join(', ')}
            </summary>
            <ul className="mt-2 flex flex-col gap-2">
              {r.matched.map((m) => (
                <li key={m.skill} className="min-w-0">
                  <span className="font-semibold">{m.skill}</span>
                  {m.evidence ? (
                    <span className="block break-words text-muted-foreground">“{m.evidence}”</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {r.missingRequired.length > 0 ? (
          <p className="text-sm">
            <span className="font-semibold">Missing must-haves:</span>{' '}
            {r.missingRequired.join(', ')}
          </p>
        ) : null}
        {r.missingInformation.length > 0 ? (
          <p className="text-sm text-muted-foreground">{r.missingInformation.join(' ')}</p>
        ) : null}
        {add ? (
          <div className="flex flex-wrap items-center gap-3">
            {outcome?.kind === 'added' ? (
              <Link
                href={`/recruiter/candidates/${r.candidateProfileId}?app=${outcome.applicationId}`}
                className="text-sm font-semibold text-foreground underline"
              >
                Added to this job. Open their application
              </Link>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={adding || outcome?.kind === 'already'}
                onClick={addToJob}
              >
                {adding ? 'Adding…' : `Add ${r.fullName.split(' ')[0] || 'them'} to this job`}
              </Button>
            )}
            {outcome && outcome.kind !== 'added' ? (
              <span
                role="status"
                className={
                  outcome.kind === 'failed' ? 'text-sm text-danger' : 'text-sm text-muted-foreground'
                }
              >
                {outcome.message}
              </span>
            ) : null}
          </div>
        ) : null}
      </li>
    </Card>
  );
}

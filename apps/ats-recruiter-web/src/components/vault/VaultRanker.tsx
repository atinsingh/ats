'use client';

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
  rankFailureMessage,
  toRequirements,
  type Ranking,
  type Requirements,
  type SkillChoice,
  type SkillRow,
} from '../../lib/vault/vault';
import type { AssignmentNote } from '../../lib/vault/assignment';
import { EvidenceBoard } from './EvidenceBoard';

const CHOICES: { value: SkillChoice; label: string }[] = [
  { value: 'must', label: 'Must have' },
  { value: 'nice', label: 'Nice to have' },
  { value: 'off', label: 'Off' },
];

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
  const [ran, setRan] = useState<{ ranking: Ranking; req: Requirements; ms: number } | null>(null);
  /** After a ranking the requirements fold to one line, so the people come first. */
  const [editing, setEditing] = useState(true);

  const req = toRequirements(rows, minYears);

  async function run() {
    setProblem('');
    if (!candidateServiceUrl) {
      setProblem('The candidate service address is not set (NEXT_PUBLIC_CANDIDATE_SERVICE_URL).');
      return;
    }
    setRunning(true);
    const started = performance.now();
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
      const ranking = (await res.json()) as Ranking;
      setRan({ ranking, req, ms: performance.now() - started });
      setEditing(false);
    } catch {
      setProblem(rankFailureMessage(0));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {ran && !editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 text-sm">
            <span className="font-semibold">Must have:</span>{' '}
            {ran.req.required.join(', ') || 'nothing'}
            {ran.req.niceToHave.length ? (
              <>
                . <span className="font-semibold">Nice to have:</span>{' '}
                {ran.req.niceToHave.join(', ')}
              </>
            ) : null}
            {ran.req.minYears != null ? `. At least ${ran.req.minYears} years.` : '.'}
          </p>
          <Button variant="outline" onClick={() => setEditing(true)}>
            Change what this order needs
          </Button>
        </div>
      ) : (
        <Card asChild>
          <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="vault-order">
            <h2 id="vault-order" className="text-section-title">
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
                      <SelectTrigger
                        aria-label={`${r.skill} requirement`}
                        className="max-w-[10rem]"
                      >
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
      )}

      {ran ? (
        <EvidenceBoard
          ranking={ran.ranking}
          req={ran.req}
          elapsedMs={ran.ms}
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

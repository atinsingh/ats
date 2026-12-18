'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  Card,
  cn,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

import {
  CAPABILITY_LABEL,
  autonomySummary,
  capabilityState,
  formatCost,
  formatRunTime,
  runTotals,
  runsFor,
  withoutAsking,
  type Agent,
  type AgentRun,
  type AgentState,
  type Capability,
  type FirmPolicy,
} from '../../lib/agents/agents';
import {
  AI_EMPLOYEES,
  EMPLOYEE_LIMIT,
  EMPLOYEE_STATUS_LABEL,
  employeeAgents,
  employeeAutonomy,
  employeeStatus,
  employeeWeek,
  setEmployeeState,
  type EmployeeStatus,
} from '../../lib/agents/employees';

const STATUS_CLASS: Record<EmployeeStatus, string> = {
  working: 'bg-success-soft text-success',
  'partly-paused': 'bg-warning-soft text-warning',
  paused: 'bg-warning-soft text-warning',
  'not-set-up': 'bg-muted text-muted-foreground',
};

const isOpen = (cap: Capability, policy: FirmPolicy) =>
  capabilityState(cap, policy).kind === 'open';

const SCHEDULES = [
  'Nightly 2:00 AM',
  'Daily 5:00 AM',
  'Daily 6:00 AM',
  'Twice daily',
  'On request',
];

export function AgentsBoard({
  agents,
  runs,
  policy,
  enabled: initialEnabled,
  now,
  timeZone,
  representative,
}: {
  agents: Agent[];
  runs: AgentRun[];
  policy: FirmPolicy;
  enabled: Capability[];
  /** ISO time the page was rendered, so server and client agree. */
  now: string;
  timeZone: string;
  representative: boolean;
}) {
  const [selectedId, setSelectedId] = useState(
    agents.find((a) => a.capability === 'shortlist')?.id ?? agents[0]?.id,
  );
  const [enabled, setEnabled] = useState(initialEnabled);
  const [states, setStates] = useState<Record<string, AgentState>>(() =>
    Object.fromEntries(agents.map((a) => [a.id, a.state])),
  );
  const [schedules, setSchedules] = useState<Record<string, string>>(() =>
    Object.fromEntries(agents.map((a) => [a.id, a.schedule])),
  );
  const [announce, setAnnounce] = useState('');

  const agent = agents.find((a) => a.id === selectedId);
  if (!agent) return <p className="text-sm text-muted-foreground">No agents on your desk.</p>;

  const at = new Date(now);
  const own = runsFor(runs, agent.id);
  const totals = runTotals(own);
  const capState = agent.capability ? capabilityState(agent.capability, policy) : null;
  const autoOn = agent.capability ? enabled.includes(agent.capability) : false;
  const paused = states[agent.id] === 'paused';
  const scheduleOptions = SCHEDULES.includes(schedules[agent.id]!)
    ? SCHEDULES
    : [schedules[agent.id]!, ...SCHEDULES];

  const setAuto = (on: boolean) => {
    if (!agent.capability || capState?.kind !== 'open') return;
    const cap = agent.capability;
    setEnabled((prev) => (on ? [...new Set([...prev, cap])] : prev.filter((c) => c !== cap)));
  };

  return (
    <div className="flex flex-col gap-5">
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Representative data. The agent run log and firm settings are not connected yet, so these
          agents and runs are samples and changes here are not stored.
        </p>
      ) : null}

      <AutonomyPanel summary={autonomySummary(agents, enabled, policy, states)} />

      <section aria-labelledby="employees-title" className="flex flex-col gap-3">
        <div>
          <h2 id="employees-title" className="font-display text-[22px] leading-7">
            Your AI Employees
          </h2>
          <p className="text-caption text-muted-foreground">{EMPLOYEE_LIMIT}</p>
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          {AI_EMPLOYEES.map((e) => {
            const own = employeeAgents(e, agents);
            const status = employeeStatus(e, agents, states);
            const week = employeeWeek(e, runs, at);
            const auto = employeeAutonomy(e, agents, enabled, policy, isOpen);
            const allPaused = status === 'paused';
            return (
              <Card asChild key={e.id}>
                <article
                  aria-labelledby={`${e.id}-name`}
                  className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 id={`${e.id}-name`} className="text-lg font-semibold">
                        {e.name}
                      </h3>
                      <p className="text-sm text-muted-foreground">{e.role}</p>
                    </div>
                    <span
                      className={cn(
                        'rounded-sm px-2 py-0.5 text-caption font-semibold',
                        STATUS_CLASS[status],
                      )}
                    >
                      {EMPLOYEE_STATUS_LABEL[status]}
                    </span>
                  </div>
                  <p className="text-sm">{e.promise}</p>
                  <dl className="grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="text-caption text-muted-foreground">Runs this week</dt>
                      <dd className="font-display text-xl tabular-nums">{week.runs}</dd>
                    </div>
                    <div>
                      <dt className="text-caption text-muted-foreground">Failed</dt>
                      <dd
                        className={cn(
                          'font-display text-xl tabular-nums',
                          week.failed > 0 && 'text-danger',
                        )}
                      >
                        {week.failed}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-caption text-muted-foreground">AI cost</dt>
                      <dd className="font-display text-xl tabular-nums">
                        {formatCost(week.costCents)}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-sm">
                    <span className="font-semibold">Without asking: </span>
                    {auto.length
                      ? auto.map((c) => CAPABILITY_LABEL[c].toLowerCase()).join(', ')
                      : 'nothing, it only drafts'}
                  </p>
                  <div>
                    <p className="mb-1 text-caption text-muted-foreground">Runs these agents</p>
                    <ul className="flex flex-wrap gap-2">
                      {own.map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            aria-pressed={a.id === agent.id}
                            onClick={() => {
                              setSelectedId(a.id);
                              setAnnounce('');
                            }}
                            className={cn(
                              'min-h-target rounded-md border border-border px-3 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              a.id === agent.id && 'bg-muted font-semibold',
                              (states[a.id] ?? a.state) === 'paused' && 'text-muted-foreground',
                            )}
                          >
                            {a.name.replace(/ agent$/, '')}
                            {(states[a.id] ?? a.state) === 'paused' ? ' (paused)' : ''}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button asChild variant="outline" className="min-h-target">
                      <a href={`/recruiter/agents/hire/${e.id}`}>Set up {e.name}</a>
                    </Button>
                    <Button
                      variant="ghost"
                      className="min-h-target"
                      disabled={!own.length}
                      onClick={() => {
                        setStates((s) => setEmployeeState(e, s, allPaused ? 'running' : 'paused'));
                        setAnnounce(
                          allPaused
                            ? `${e.name} resumed.`
                            : `${e.name} paused. None of its agents will run until you resume it.`,
                        );
                      }}
                    >
                      {allPaused ? `Resume ${e.name}` : `Pause ${e.name}`}
                    </Button>
                  </div>
                </article>
              </Card>
            );
          })}
        </div>
      </section>

      <Card asChild>
        <section aria-label="Your agents" className="overflow-x-auto">
          <Table className="min-w-[860px]">
            <TableCaption className="sr-only">
              Your agents, what each does, when it runs and what it may do without asking.
            </TableCaption>
            <TableHeader>
              <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                <TableHead scope="col" className="px-4 py-3 font-semibold">
                  Agent
                </TableHead>
                <TableHead scope="col" className="px-3 py-3 font-semibold">
                  What it does
                </TableHead>
                <TableHead scope="col" className="px-3 py-3 font-semibold">
                  Runs
                </TableHead>
                <TableHead scope="col" className="px-3 py-3 font-semibold">
                  Last run
                </TableHead>
                <TableHead scope="col" className="px-3 py-3 font-semibold">
                  Without asking
                </TableHead>
                <TableHead scope="col" className="px-4 py-3 font-semibold">
                  State
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agents.map((a) => {
                const selected = a.id === agent.id;
                const isPaused = states[a.id] === 'paused';
                return (
                  <TableRow key={a.id} className={cn(selected && 'bg-muted')}>
                    <th scope="row" className="px-4 py-2 text-left font-medium">
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedId(a.id);
                          setAnnounce('');
                        }}
                        className="min-h-target rounded-md text-left underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {a.name}
                      </button>
                    </th>
                    <TableCell className="px-3 py-2">{a.job}</TableCell>
                    <TableCell className="whitespace-nowrap px-3 py-2">{schedules[a.id]}</TableCell>
                    <TableCell className="px-3 py-2">{a.lastRun}</TableCell>
                    <TableCell className="whitespace-nowrap px-3 py-2">
                      {withoutAsking(a, enabled, policy)}
                    </TableCell>
                    <TableCell className="px-4 py-2">
                      <span
                        className={cn(
                          'rounded-sm px-2 py-0.5 text-caption font-semibold',
                          isPaused
                            ? 'bg-warning-soft text-warning'
                            : 'bg-success-soft text-success',
                        )}
                      >
                        {isPaused ? 'Paused' : 'Running'}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </section>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card asChild>
          <section aria-labelledby="runs-title" className="flex min-w-0 flex-col gap-3 p-5 sm:p-6">
            <div>
              <h2 id="runs-title" className="font-display text-[22px] leading-7">
                {agent.name} runs
              </h2>
              <p className="text-caption text-muted-foreground">
                Inputs, outputs and cost for every run, kept in the activity log.
                {own.length
                  ? ` ${totals.count} recent, ${formatCost(totals.costCents)} in all${
                      totals.failed ? `, ${totals.failed} failed` : ''
                    }.`
                  : ''}
              </p>
            </div>
            {own.length ? (
              <div
                className="overflow-x-auto"
                tabIndex={0}
                role="region"
                aria-label={`Recent runs of the ${agent.name}`}
              >
                <Table className="min-w-[620px]">
                  <TableCaption className="sr-only">Recent runs of the {agent.name}.</TableCaption>
                  <TableHeader>
                    <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                      <TableHead scope="col" className="px-3 py-2 font-semibold">
                        Run
                      </TableHead>
                      <TableHead scope="col" className="px-3 py-2 font-semibold">
                        Input
                      </TableHead>
                      <TableHead scope="col" className="px-3 py-2 font-semibold">
                        Output
                      </TableHead>
                      <TableHead scope="col" className="px-3 py-2 text-right font-semibold">
                        Cost
                      </TableHead>
                      <TableHead scope="col" className="px-3 py-2 font-semibold">
                        Result
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {own.map((r) => (
                      <TableRow key={r.id}>
                        <th
                          scope="row"
                          className="whitespace-nowrap px-3 py-2 text-left font-medium"
                        >
                          {formatRunTime(r.at, at, timeZone)}
                        </th>
                        <TableCell className="px-3 py-2">{r.input}</TableCell>
                        <TableCell
                          className={cn('px-3 py-2', r.failed && 'font-semibold text-danger')}
                        >
                          {r.output}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">
                          {formatCost(r.costCents)}
                        </TableCell>
                        <TableCell className="px-3 py-2">{r.result}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No runs recorded in the last week.</p>
            )}
          </section>
        </Card>

        <Card asChild>
          <section
            aria-labelledby="agent-settings-title"
            className="flex min-w-0 flex-col gap-4 p-5 sm:p-6"
          >
            <h2 id="agent-settings-title" className="font-display text-[22px] leading-7">
              {agent.name} settings
            </h2>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold">Without asking</legend>
              <RadioGroup
                className="gap-2"
                value={autoOn && capState?.kind === 'open' ? 'auto' : 'draft'}
                onValueChange={(v) => setAuto(v === 'auto')}
              >
                <div className="flex items-start gap-2 text-sm">
                  <RadioGroupItem id="autonomy-draft" value="draft" className="mt-0.5" />
                  <Label htmlFor="autonomy-draft" className="font-normal">
                    Draft only: every proposal waits in your Review queue
                  </Label>
                </div>
                {agent.capability ? (
                  <div
                    className={cn(
                      'flex items-start gap-2 text-sm',
                      capState?.kind !== 'open' && 'text-muted-foreground',
                    )}
                  >
                    <RadioGroupItem
                      id="autonomy-auto"
                      value="auto"
                      className="mt-0.5"
                      disabled={capState?.kind !== 'open'}
                      aria-describedby="autonomy-hint"
                    />
                    <Label htmlFor="autonomy-auto" className="font-normal text-current">
                      {CAPABILITY_LABEL[agent.capability]}
                      <span id="autonomy-hint" className="block text-caption text-muted-foreground">
                        {capState?.kind === 'open'
                          ? 'Allowed by your firm. Everything it does still shows in the activity log.'
                          : capState?.reason}
                      </span>
                    </Label>
                  </div>
                ) : (
                  <p className="text-caption text-muted-foreground">
                    This agent only drafts. Nothing it makes goes out without you.
                  </p>
                )}
              </RadioGroup>
            </fieldset>

            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="agentsboard-schedule" className="font-semibold">
                Schedule
              </Label>
              <Select
                value={schedules[agent.id]}
                onValueChange={(v) => setSchedules((s) => ({ ...s, [agent.id]: v }))}
              >
                <SelectTrigger id="agentsboard-schedule">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {scheduleOptions.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                className="min-h-target"
                onClick={() => {
                  setStates((s) => ({ ...s, [agent.id]: paused ? 'running' : 'paused' }));
                  setAnnounce(
                    paused
                      ? `${agent.name} resumed.`
                      : `${agent.name} paused. It will not run until you resume it.`,
                  );
                }}
              >
                {paused ? 'Resume agent' : 'Pause agent'}
              </Button>
              <Button
                className="min-h-target"
                onClick={() =>
                  setAnnounce('Saved for this visit. Agent settings are not stored yet.')
                }
              >
                Save
              </Button>
            </div>
            <p role="status" className="min-h-5 text-caption text-muted-foreground">
              {announce}
            </p>
          </section>
        </Card>
      </div>
    </div>
  );
}

function AutonomyPanel({ summary }: { summary: ReturnType<typeof autonomySummary> }) {
  const waits = [
    ...summary.youApprove.map((c) => ({ cap: c, locked: false })),
    ...summary.firmLocked.map((c) => ({ cap: c, locked: true })),
  ];
  return (
    <Card asChild>
      <section aria-labelledby="autonomy-title" className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="autonomy-title" className="font-display text-[22px] leading-7">
              What your agents do without asking
            </h2>
            <p className="text-caption text-muted-foreground">
              Across your whole desk. Everything else waits in your Review queue.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="min-h-target">
            <Link href="/recruiter/settings#permissions-title">Change in Settings</Link>
          </Button>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-lg bg-success-soft p-4">
            <h3 className="text-sm font-semibold text-success">
              On its own ({summary.onItsOwn.length})
            </h3>
            {summary.onItsOwn.length ? (
              <ul className="flex flex-col gap-1.5 text-sm">
                {summary.onItsOwn.map(({ cap, agents }) => (
                  <li key={cap}>
                    {CAPABILITY_LABEL[cap]}
                    <span className="block text-caption text-muted-foreground">
                      {agents.join(', ')}, logged in the activity log
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm">Nothing. Every agent only drafts.</p>
            )}
          </div>
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-4">
            <h3 className="text-sm font-semibold">Waits for your OK ({waits.length})</h3>
            <ul className="flex flex-col gap-1.5 text-sm">
              {waits.map(({ cap, locked }) => (
                <li key={cap}>
                  {CAPABILITY_LABEL[cap]}
                  {locked ? (
                    <span className="block text-caption text-muted-foreground">
                      Locked by your firm&apos;s AI policy
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
            <h3 className="text-sm font-semibold">Never: a person decides</h3>
            <ul className="flex flex-col gap-1.5 text-sm">
              {summary.never.map((cap) => (
                <li key={cap}>{CAPABILITY_LABEL[cap]}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </Card>
  );
}

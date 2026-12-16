import assert from 'node:assert/strict';
import { test } from 'node:test';

import { capabilityState, type FirmPolicy } from '../src/lib/agents/agents.ts';
import {
  AI_EMPLOYEES,
  employeeAgents,
  employeeAutonomy,
  employeeStatus,
  employeeWeek,
  setEmployeeState,
} from '../src/lib/agents/employees.ts';
import {
  representativeAgents,
  representativeEnabled,
  representativePolicy,
  representativeRuns,
} from '../src/lib/agents/representative.ts';

const [recruiter, bdRep] = AI_EMPLOYEES as [(typeof AI_EMPLOYEES)[0], (typeof AI_EMPLOYEES)[0]];
const agents = representativeAgents();
const states = Object.fromEntries(agents.map((a) => [a.id, a.state]));
const isOpen = (c: Parameters<typeof capabilityState>[0], p: FirmPolicy) =>
  capabilityState(c, p).kind === 'open';

test('every desk agent belongs to exactly one AI Employee', () => {
  const owned = AI_EMPLOYEES.flatMap((e) => e.agentIds);
  assert.equal(new Set(owned).size, owned.length);
  assert.deepEqual([...owned].sort(), agents.map((a) => a.id).sort());
});

test('an employee lists its agents in its own order and skips missing ones', () => {
  assert.deepEqual(
    employeeAgents(recruiter, agents).map((a) => a.id),
    ['sourcing', 'outreach', 'screening', 'submittal', 'coordinator'],
  );
  assert.deepEqual(
    employeeAgents(
      bdRep,
      agents.filter((a) => a.id !== 'intake'),
    ).map((a) => a.id),
    ['client-sourcing', 'account'],
  );
});

test('status is working, partly paused, paused or not set up', () => {
  assert.equal(employeeStatus(recruiter, agents, states), 'working');
  // The representative account agent is paused, so the BD Rep is only partly working.
  assert.equal(employeeStatus(bdRep, agents, states), 'partly-paused');
  assert.equal(employeeStatus(bdRep, agents, setEmployeeState(bdRep, states, 'paused')), 'paused');
  assert.equal(employeeStatus(bdRep, [], {}), 'not-set-up');
});

test('pausing an employee pauses only its own agents', () => {
  const next = setEmployeeState(recruiter, states, 'paused');
  for (const id of recruiter.agentIds) assert.equal(next[id], 'paused');
  assert.equal(next['client-sourcing'], 'running');
  assert.equal(states.sourcing, 'running', 'input is not changed');
});

test('the week counts only runs in the last seven days for the employee', () => {
  const now = new Date('2026-11-25T15:00:00Z');
  const at = (daysAgo: number, time: string) => {
    const [h, m] = time.split(':').map(Number);
    return new Date(Date.UTC(2026, 10, 25 - daysAgo, h! + 5, m!)).toISOString();
  };
  const runs = representativeRuns(at);
  const week = employeeWeek(recruiter, runs, now);
  const expected = runs.filter(
    (r) =>
      recruiter.agentIds.includes(r.agentId) && Date.parse(r.at) > now.getTime() - 7 * 86_400_000,
  );
  assert.equal(week.runs, expected.length);
  assert.equal(week.failed, expected.filter((r) => r.failed).length);
  assert.equal(
    week.costCents,
    expected.reduce((s, r) => s + r.costCents, 0),
  );
  assert.equal(employeeWeek(recruiter, runs, new Date('2027-01-30T00:00:00Z')).runs, 0);
});

test('autonomy needs the recruiter switch, the firm policy and the platform rule', () => {
  const policy = representativePolicy();
  assert.deepEqual(employeeAutonomy(recruiter, agents, representativeEnabled(), policy, isOpen), [
    'shortlist',
    'interview-reminders',
  ]);
  // Switching on declines does nothing: no policy can open it.
  assert.deepEqual(employeeAutonomy(recruiter, agents, ['decline-applicants'], policy, isOpen), []);
  // First outreach is switched on but the firm keeps it on approval.
  assert.deepEqual(employeeAutonomy(recruiter, agents, ['first-outreach'], policy, isOpen), []);
  assert.deepEqual(employeeAutonomy(bdRep, agents, ['timesheet-reminders'], policy, isOpen), [
    'timesheet-reminders',
  ]);
});

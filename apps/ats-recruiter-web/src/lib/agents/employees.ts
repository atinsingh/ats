import type { Agent, AgentRun, AgentState, Capability, FirmPolicy } from './agents';

/**
 * AI Employees: the eight desk agents grouped into two named workers a firm "hires", so a
 * staffing desk sees an AI Recruiter and an AI BD Rep rather than a list of agents. Grouping only:
 * every agent keeps its own schedule, policy limits and run log. Pure and unit-tested
 * (test/employees.test.ts).
 */

export type EmployeeId = 'ai-recruiter' | 'ai-bd-rep';

export interface AiEmployee {
  id: EmployeeId;
  name: string;
  /** One line: the job this employee does for the desk. */
  role: string;
  /** What the desk gets, in the employee's words of work. */
  promise: string;
  /** Agent ids this employee runs, in the order the work happens. */
  agentIds: readonly string[];
}

export const AI_EMPLOYEES: readonly AiEmployee[] = [
  {
    id: 'ai-recruiter',
    name: 'AI Recruiter',
    role: 'Fills your open orders, starting with people you already have',
    promise:
      'Finds people you already have who match each new order, with the evidence for each match, and drafts outreach, screening summaries and submittal packs, and offers interview times.',
    agentIds: ['sourcing', 'outreach', 'screening', 'submittal', 'coordinator'],
  },
  {
    id: 'ai-bd-rep',
    name: 'AI BD Rep',
    role: 'Finds and grows the clients who hire your bench',
    promise:
      'Spots companies hiring for skills your bench has, drafts intros, turns client emails into job orders and flags assignments ending soon.',
    agentIds: ['client-sourcing', 'intake', 'account'],
  },
];

/**
 * Platform rule shown on every employee: no firm policy can let AI reject or advance a candidate.
 */
export const EMPLOYEE_LIMIT =
  'Never rejects or advances a candidate. Everything else waits for your approval unless your firm allows it.';

/** The agents an employee runs, in its order. Agents missing from the desk are skipped. */
export function employeeAgents(employee: AiEmployee, agents: readonly Agent[]): Agent[] {
  return employee.agentIds
    .map((id) => agents.find((a) => a.id === id))
    .filter((a): a is Agent => Boolean(a));
}

export type EmployeeStatus = 'working' | 'partly-paused' | 'paused' | 'not-set-up';

export const EMPLOYEE_STATUS_LABEL: Record<EmployeeStatus, string> = {
  working: 'Working',
  'partly-paused': 'Partly paused',
  paused: 'Paused',
  'not-set-up': 'Not set up',
};

export function employeeStatus(
  employee: AiEmployee,
  agents: readonly Agent[],
  states: Readonly<Record<string, AgentState>>,
): EmployeeStatus {
  const own = employeeAgents(employee, agents);
  if (!own.length) return 'not-set-up';
  const paused = own.filter((a) => (states[a.id] ?? a.state) === 'paused').length;
  if (paused === 0) return 'working';
  return paused === own.length ? 'paused' : 'partly-paused';
}

const WEEK_MS = 7 * 86_400_000;

/** Runs in the seven days before `now`, with failures and cost, across the employee's agents. */
export function employeeWeek(employee: AiEmployee, runs: readonly AgentRun[], now: Date) {
  const since = now.getTime() - WEEK_MS;
  const own = runs.filter((r) => {
    const t = Date.parse(r.at);
    return employee.agentIds.includes(r.agentId) && t > since && t <= now.getTime();
  });
  return {
    runs: own.length,
    failed: own.filter((r) => r.failed).length,
    costCents: own.reduce((sum, r) => sum + r.costCents, 0),
  };
}

/**
 * The capabilities this employee may use without asking: switched on by the recruiter, opened by
 * the firm's policy and not ruled out by the platform. Empty means it only drafts.
 */
export function employeeAutonomy(
  employee: AiEmployee,
  agents: readonly Agent[],
  enabled: readonly Capability[],
  policy: FirmPolicy,
  isOpen: (cap: Capability, policy: FirmPolicy) => boolean,
): Capability[] {
  const caps = employeeAgents(employee, agents)
    .map((a) => a.capability)
    .filter((c): c is Capability => Boolean(c));
  return [...new Set(caps)].filter((c) => enabled.includes(c) && isOpen(c, policy));
}

/** The next state for every agent when the recruiter pauses or resumes a whole employee. */
export function setEmployeeState(
  employee: AiEmployee,
  states: Readonly<Record<string, AgentState>>,
  to: AgentState,
): Record<string, AgentState> {
  const next = { ...states };
  for (const id of employee.agentIds) if (id in next) next[id] = to;
  return next;
}

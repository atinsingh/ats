/**
 * A recruiter's desk (IATS-259): every open order they work, oldest problem first, with the one
 * next action that moves it. Pure and unit-tested (test/desk.test.ts). Each action names the rule
 * that chose it; nothing here contacts anyone or judges a candidate.
 */
import { NO_SUBMITTAL_DAYS, type AccountOrder } from '../accounts/account.ts';
import { promiseState, shortlistDueBy, timeLeft } from '../promise/promise.ts';
import { canChase } from '../submittals/chase.ts';

export interface DeskOrder extends AccountOrder {
  client: string;
  clientId: string;
  /** Name of the PIC, when recorded. */
  picName?: string | null;
  /** When the first ranked shortlist was shared, if it has been. */
  firstShortlistAt?: string | null;
  /** The client's last reply on any submittal for this order. */
  lastClientActivityAt?: string | null;
  /** IATS-273: submittals on the order with a reply or call waiting on you, or a fresh decision. */
  repliesWaiting?: number;
}

/** Days without a client reply, with submittals waiting, before chasing the PIC. */
export const CHASE_DAYS = 3;

export type DeskTone = 'danger' | 'warning' | 'ok';

export interface NextAction {
  label: string;
  why: string;
  tone: DeskTone;
  href: string;
}

const DAY = 86_400_000;

export function nextAction(o: DeskOrder, now: Date, timeZone: string): NextAction {
  const age = Math.max(0, Math.floor((now.getTime() - Date.parse(o.openedAt)) / DAY));
  const promise = promiseState(
    {
      id: o.id,
      title: o.title,
      client: o.client,
      openedAt: o.openedAt,
      firstShortlistAt: o.firstShortlistAt,
      href: '',
    },
    timeZone,
    now,
  );
  if (!o.firstShortlistAt && (promise === 'at-risk' || promise === 'missed')) {
    return {
      label: 'Share a shortlist',
      why: `Shortlist promise: ${timeLeft(shortlistDueBy(o.openedAt, timeZone), now)}.`,
      tone: 'danger',
      href: `/recruiter/jobs/${o.id}/vault`,
    };
  }
  if (o.submitted === 0 && age >= NO_SUBMITTAL_DAYS) {
    return {
      label: 'Submit someone',
      why: `Open ${age} days with no submittal (rule: ${NO_SUBMITTAL_DAYS}).`,
      tone: 'danger',
      href: `/recruiter/applications?job=${o.id}&view=needs-review`,
    };
  }
  // Never chase while an outside reply or a recorded decision is waiting on the recruiter.
  if (o.awaitingClient > 0 && canChase(o)) {
    const quiet = o.lastClientActivityAt
      ? Math.floor((now.getTime() - Date.parse(o.lastClientActivityAt)) / DAY)
      : null;
    if (quiet === null || quiet >= CHASE_DAYS) {
      return {
        label: o.picName ? `Chase ${o.picName} for feedback` : 'Chase the client for feedback',
        why: `${o.awaitingClient} waiting, no recorded decision ${quiet === null ? 'on record' : `in ${quiet} days`} (rule: ${CHASE_DAYS}).`,
        tone: 'warning',
        href: `/recruiter/clients/${o.clientId}`,
      };
    }
  }
  if (!o.picId) {
    return {
      label: 'Record who gave this order',
      why: 'No PIC, so client follow-up has no owner.',
      tone: 'warning',
      href: `/recruiter/jobs/${o.id}#pic`,
    };
  }
  return {
    label: 'On track',
    why: o.submitted
      ? `${o.submitted} submitted, client replying.`
      : 'Shortlist shared, within the first days.',
    tone: 'ok',
    href: `/recruiter/jobs/${o.id}`,
  };
}

const RANK: Record<DeskTone, number> = { danger: 0, warning: 1, ok: 2 };

export interface DeskRow {
  order: DeskOrder;
  ageDays: number;
  action: NextAction;
}

/** Open orders only, most urgent action first, then oldest first. */
export function deskRows(orders: readonly DeskOrder[], now: Date, timeZone: string): DeskRow[] {
  return orders
    .filter((o) => ['PUBLISHED', 'DRAFT', 'ON_HOLD'].includes(o.status))
    .map((o) => ({
      order: o,
      ageDays: Math.max(0, Math.floor((now.getTime() - Date.parse(o.openedAt)) / DAY)),
      action: nextAction(o, now, timeZone),
    }))
    .sort((a, b) => RANK[a.action.tone] - RANK[b.action.tone] || b.ageDays - a.ageDays);
}

export interface DeskLoad {
  open: number;
  needAction: number;
  awaitingClient: number;
  oldestDays: number | null;
}

export function deskLoad(rows: readonly DeskRow[]): DeskLoad {
  return {
    open: rows.length,
    needAction: rows.filter((r) => r.action.tone !== 'ok').length,
    awaitingClient: rows.reduce((n, r) => n + r.order.awaitingClient, 0),
    oldestDays: rows.length ? Math.max(...rows.map((r) => r.ageDays)) : null,
  };
}

/** Representative desk until order ownership is stored. Fictional; dates relative to now. */
export function representativeDesk(now: Date): DeskOrder[] {
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  return [
    {
      id: 'ord-java',
      title: 'Senior Java Developer',
      client: 'Northwind Health',
      clientId: 'northwind',
      status: 'PUBLISHED',
      openedAt: ago(72),
      picId: 'c-dana',
      picName: 'Dana Whitfield',
      recruiter: 'You',
      submitted: 3,
      awaitingClient: 2,
      placed: 0,
      firstShortlistAt: ago(60),
      lastClientActivityAt: ago(110),
    },
    {
      id: 'ord-cloud',
      title: 'Cloud Security Analyst',
      client: 'Fabrikam Insurance',
      clientId: 'fabrikam',
      status: 'PUBLISHED',
      openedAt: ago(22),
      picId: 'c-ivy',
      picName: 'Ivy Chen',
      recruiter: 'You',
      submitted: 0,
      awaitingClient: 0,
      placed: 0,
    },
    {
      id: 'ord-qa',
      title: 'QA Automation Lead',
      client: 'Northwind Health',
      clientId: 'northwind',
      status: 'PUBLISHED',
      openedAt: ago(288),
      picId: 'c-tom',
      picName: 'Tom Becker',
      recruiter: 'You',
      submitted: 0,
      awaitingClient: 0,
      placed: 0,
      firstShortlistAt: ago(270),
    },
    {
      id: 'ord-bi',
      title: 'BI Analyst (contract)',
      client: 'Northwind Health',
      clientId: 'northwind',
      status: 'PUBLISHED',
      openedAt: ago(24),
      picId: null,
      recruiter: 'You',
      submitted: 0,
      awaitingClient: 0,
      placed: 0,
      firstShortlistAt: ago(20),
    },
    {
      id: 'ord-pm',
      title: 'Technical Project Manager',
      client: 'Contoso Retail',
      clientId: 'contoso',
      status: 'PUBLISHED',
      openedAt: ago(30),
      picId: 'c-li',
      picName: 'Li Wei',
      recruiter: 'You',
      submitted: 1,
      awaitingClient: 1,
      placed: 0,
      firstShortlistAt: ago(26),
      lastClientActivityAt: ago(5),
    },
  ];
}

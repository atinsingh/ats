/**
 * One client account, as an account manager sees it (IATS-259): the people at the client, which of
 * them gave each job order (its PIC, the client's person in charge), and what needs doing next.
 *
 * Pure and unit-tested (test/account.test.ts). Every flag is a plain date or count rule with the
 * rule named in its text; nothing here contacts anyone or judges a candidate.
 */

export type ContactRole = 'HIRING_MANAGER' | 'PROCUREMENT' | 'HR' | 'EXECUTIVE' | 'MSP' | 'OTHER';

export const ROLE_LABEL: Record<ContactRole, string> = {
  HIRING_MANAGER: 'Hiring manager',
  PROCUREMENT: 'Procurement',
  HR: 'HR',
  EXECUTIVE: 'Executive',
  MSP: 'MSP / VMS',
  OTHER: 'Other',
};

export interface AccountContact {
  id: string;
  fullName: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  role: ContactRole;
  primary: boolean;
  active: boolean;
  lastContactAt?: string | null;
}

export interface AccountOrder {
  id: string;
  title: string;
  /** PUBLISHED, DRAFT, CLOSED, FILLED... */
  status: string;
  openedAt: string;
  /** The contact who gave the order, when recorded. */
  picId?: string | null;
  /** Recruiter working the order. */
  recruiter?: string | null;
  /** People submitted to the client for this order. */
  submitted: number;
  /** Submittals the client has not answered yet. */
  awaitingClient: number;
  placed: number;
}

/** A PIC with open orders and no contact for this many days is flagged. */
export const PIC_QUIET_DAYS = 7;
/** An open order older than this with nobody submitted is flagged. */
export const NO_SUBMITTAL_DAYS = 5;

const DAY = 86_400_000;
const OPEN = new Set(['PUBLISHED', 'DRAFT', 'ON_HOLD']);

export const isOpen = (o: AccountOrder) => OPEN.has(o.status);

const days = (from: string | null | undefined, now: Date) =>
  from ? Math.floor((now.getTime() - Date.parse(from)) / DAY) : null;

export interface ContactSummary extends AccountContact {
  ordersGiven: number;
  openOrders: number;
  placed: number;
  /** Placed orders out of the orders this contact gave that have closed or been filled. */
  lastOrderAt: string | null;
  daysSinceContact: number | null;
}

/** Per contact: what they gave us and when we last spoke. Primary first, then most orders. */
export function contactSummaries(
  contacts: readonly AccountContact[],
  orders: readonly AccountOrder[],
  now: Date,
): ContactSummary[] {
  return contacts
    .map((c) => {
      const mine = orders.filter((o) => o.picId === c.id);
      const last =
        mine
          .map((o) => o.openedAt)
          .sort()
          .at(-1) ?? null;
      return {
        ...c,
        ordersGiven: mine.length,
        openOrders: mine.filter(isOpen).length,
        placed: mine.reduce((n, o) => n + o.placed, 0),
        lastOrderAt: last,
        daysSinceContact: days(c.lastContactAt, now),
      };
    })
    .sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        Number(b.active) - Number(a.active) ||
        b.ordersGiven - a.ordersGiven ||
        a.fullName.localeCompare(b.fullName),
    );
}

export type ActionTone = 'danger' | 'warning' | 'info';

export interface AccountAction {
  id: string;
  tone: ActionTone;
  title: string;
  /** The rule that fired, in words. */
  why: string;
  /** Where to act: an order, or a contact anchor on this page. */
  href: string;
}

const TONE_RANK: Record<ActionTone, number> = { danger: 0, warning: 1, info: 2 };

/**
 * What the account manager should do next on this account, most urgent first. Each item names the
 * rule behind it so the manager can judge it.
 */
export function accountActions(
  contacts: readonly AccountContact[],
  orders: readonly AccountOrder[],
  now: Date,
): AccountAction[] {
  const out: AccountAction[] = [];
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const open = orders.filter(isOpen);

  for (const o of open) {
    if (!o.picId) {
      out.push({
        id: `nopic-${o.id}`,
        tone: 'warning',
        title: `Record who gave "${o.title}"`,
        why: 'No PIC on this order, so nobody owns client follow-up.',
        href: `/recruiter/jobs/${o.id}#pic`,
      });
    }
    const age = days(o.openedAt, now) ?? 0;
    if (o.submitted === 0 && age >= NO_SUBMITTAL_DAYS) {
      out.push({
        id: `nosub-${o.id}`,
        tone: 'danger',
        title: `Nobody submitted to "${o.title}" yet`,
        why: `Open ${age} days with no submittal (rule: ${NO_SUBMITTAL_DAYS} days).`,
        href: `/recruiter/jobs/${o.id}`,
      });
    }
  }

  for (const c of contacts) {
    if (!c.active) continue;
    const mineOpen = open.filter((o) => o.picId === c.id);
    if (!mineOpen.length) continue;
    const waiting = mineOpen.reduce((n, o) => n + o.awaitingClient, 0);
    const quiet = days(c.lastContactAt, now);
    if (waiting > 0 && (quiet === null || quiet >= PIC_QUIET_DAYS)) {
      out.push({
        id: `quiet-${c.id}`,
        tone: 'danger',
        title: `Call ${c.fullName} about ${waiting} ${waiting === 1 ? 'submittal' : 'submittals'} waiting`,
        why:
          quiet === null
            ? 'PIC on an open order, never contacted on record.'
            : `PIC on ${mineOpen.length} open ${mineOpen.length === 1 ? 'order' : 'orders'}, no contact in ${quiet} days (rule: ${PIC_QUIET_DAYS}).`,
        href: `#contact-${c.id}`,
      });
    }
  }

  // A PIC who left the client (inactive) still on open orders needs a new owner.
  for (const o of open) {
    const pic = o.picId ? byId.get(o.picId) : undefined;
    if (pic && !pic.active) {
      out.push({
        id: `gone-${o.id}`,
        tone: 'warning',
        title: `Find a new PIC for "${o.title}"`,
        why: `${pic.fullName} is marked as no longer at the client.`,
        href: `/recruiter/jobs/${o.id}#pic`,
      });
    }
  }

  if (contacts.length && !contacts.some((c) => c.primary && c.active)) {
    out.push({
      id: 'noprimary',
      tone: 'info',
      title: 'Choose a primary contact',
      why: 'Nobody is marked as the main contact for this account.',
      href: '#contacts',
    });
  }
  if (!contacts.length) {
    out.push({
      id: 'nocontacts',
      tone: 'warning',
      title: 'Add the people you work with at this client',
      why: 'No contacts on record, so orders cannot name a PIC.',
      href: '#contacts',
    });
  }

  return out.sort(
    (a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || a.title.localeCompare(b.title),
  );
}

export interface AccountTotals {
  openOrders: number;
  withPic: number;
  awaitingClient: number;
  placed: number;
  /** Placements per order given, across closed and open orders, or null with no orders. */
  fillRate: number | null;
}

export function accountTotals(orders: readonly AccountOrder[]): AccountTotals {
  const open = orders.filter(isOpen);
  const placedOrders = orders.filter((o) => o.placed > 0).length;
  return {
    openOrders: open.length,
    withPic: open.filter((o) => o.picId).length,
    awaitingClient: open.reduce((n, o) => n + o.awaitingClient, 0),
    placed: orders.reduce((n, o) => n + o.placed, 0),
    fillRate: orders.length ? placedOrders / orders.length : null,
  };
}

/** "today", "1 day ago", "12 days ago", or "never". */
export function sinceText(d: number | null): string {
  if (d === null) return 'never';
  if (d <= 0) return 'today';
  return d === 1 ? '1 day ago' : `${d} days ago`;
}

/**
 * Representative account until contacts and PICs are recorded. People and roles are fictional;
 * dates are relative to now so every rule has an example.
 */
export function representativeAccount(now: Date): {
  contacts: AccountContact[];
  orders: AccountOrder[];
} {
  const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
  return {
    contacts: [
      {
        id: 'c-dana',
        fullName: 'Dana Whitfield',
        title: 'Director, Platform Engineering',
        email: 'dana.whitfield@northwind.example',
        phone: '+1 416 555 0142',
        role: 'HIRING_MANAGER',
        primary: true,
        active: true,
        lastContactAt: ago(9),
      },
      {
        id: 'c-raj',
        fullName: 'Raj Mehta',
        title: 'Manager, Data & Analytics',
        email: 'raj.mehta@northwind.example',
        role: 'HIRING_MANAGER',
        primary: false,
        active: true,
        lastContactAt: ago(2),
      },
      {
        id: 'c-elena',
        fullName: 'Elena Novak',
        title: 'Contingent Workforce Lead',
        email: 'elena.novak@northwind.example',
        role: 'MSP',
        primary: false,
        active: true,
        lastContactAt: ago(1),
      },
      {
        id: 'c-tom',
        fullName: 'Tom Becker',
        title: 'Former IT Manager',
        role: 'HIRING_MANAGER',
        primary: false,
        active: false,
        lastContactAt: ago(60),
      },
    ],
    orders: [
      {
        id: 'ord-java',
        title: 'Senior Java Developer',
        status: 'PUBLISHED',
        openedAt: ago(3),
        picId: 'c-dana',
        recruiter: 'You',
        submitted: 3,
        awaitingClient: 2,
        placed: 0,
      },
      {
        id: 'ord-sre',
        title: 'Site Reliability Engineer',
        status: 'PUBLISHED',
        openedAt: ago(8),
        picId: 'c-dana',
        recruiter: 'Ben C.',
        submitted: 0,
        awaitingClient: 0,
        placed: 0,
      },
      {
        id: 'ord-bi',
        title: 'BI Analyst (contract)',
        status: 'PUBLISHED',
        openedAt: ago(1),
        picId: null,
        recruiter: 'You',
        submitted: 0,
        awaitingClient: 0,
        placed: 0,
      },
      {
        id: 'ord-qa',
        title: 'QA Automation Lead',
        status: 'PUBLISHED',
        openedAt: ago(12),
        picId: 'c-tom',
        recruiter: 'You',
        submitted: 2,
        awaitingClient: 1,
        placed: 0,
      },
      {
        id: 'ord-data',
        title: 'Data Engineer',
        status: 'FILLED',
        openedAt: ago(40),
        picId: 'c-raj',
        recruiter: 'You',
        submitted: 4,
        awaitingClient: 0,
        placed: 1,
      },
    ],
  };
}

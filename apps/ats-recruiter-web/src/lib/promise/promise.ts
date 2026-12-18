/**
 * The "Shortlist for every order" promise (product owner, 2026-12-16): every new order gets a
 * ranked shortlist from the firm's own vault within one business day, or next month is free.
 *
 * This module is the clock and the scorecard behind that promise. It only measures and links; it
 * never ranks, contacts or decides about a candidate. Pure and unit-tested (test/promise.test.ts).
 */

/** Hours before the deadline at which an open order counts as at risk. */
export const AT_RISK_HOURS = 4;

const ymd = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Day of week for a calendar date, 0 = Sunday. */
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** The nth (1-based) given weekday of a month. */
function nthWeekday(y: number, m: number, weekday: number, n: number): string {
  const first = dow(y, m, 1);
  return ymd(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

/** Easter Sunday (anonymous Gregorian algorithm). */
function easter(y: number): { m: number; d: number } {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const mm = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * mm + 114) / 31);
  return { m: month, d: ((h + l - 7 * mm + 114) % 31) + 1 };
}

const addDays = (day: string, n: number) => {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/**
 * Ontario statutory holidays for a year, as observed: a fixed-date holiday that falls on a
 * weekend moves to the next weekday that is not already a holiday (Christmas on Saturday is
 * observed Monday, Boxing Day on Sunday is observed Tuesday). Firms outside Ontario will need their
 * own calendar; until firm settings exist this is the only one.
 */
export function ontarioHolidays(y: number): Set<string> {
  const out = new Set<string>();
  const e = easter(y);
  out.add(addDays(ymd(y, e.m, e.d), -2)); // Good Friday
  out.add(nthWeekday(y, 2, 1, 3)); // Family Day
  // Victoria Day: the Monday before May 25.
  const may24 = dow(y, 5, 24);
  out.add(ymd(y, 5, 24 - ((may24 + 6) % 7)));
  out.add(nthWeekday(y, 9, 1, 1)); // Labour Day
  out.add(nthWeekday(y, 10, 1, 2)); // Thanksgiving
  for (const [m, d] of [
    [1, 1],
    [7, 1],
    [12, 25],
    [12, 26],
  ] as const) {
    let day = ymd(y, m, d);
    for (;;) {
      const w = new Date(`${day}T12:00:00Z`).getUTCDay();
      if (w !== 0 && w !== 6 && !out.has(day)) break;
      day = addDays(day, 1);
    }
    out.add(day);
  }
  return out;
}

/** "2026-12-25" for an instant, in the firm's time zone. */
export const localDay = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(at)
    .slice(0, 10);

/** True for Monday to Friday local dates that are not a statutory holiday. */
export function isBusinessDay(at: Date, timeZone: string): boolean {
  const day = localDay(at, timeZone);
  const w = new Date(`${day}T12:00:00Z`).getUTCDay();
  if (w === 0 || w === 6) return false;
  return !ontarioHolidays(Number(day.slice(0, 4))).has(day);
}

/**
 * When an order's shortlist is due: the same time of day on the next business day after it
 * opened, skipping weekends and statutory holidays in the firm's time zone.
 */
export function shortlistDueBy(openedAt: string, timeZone: string): string {
  let due = new Date(Date.parse(openedAt) + 86_400_000);
  while (!isBusinessDay(due, timeZone)) due = new Date(due.getTime() + 86_400_000);
  return due.toISOString();
}

export type PromiseState = 'met' | 'missed' | 'at-risk' | 'on-track';

export interface Order {
  id: string;
  title: string;
  client: string;
  /** When the order reached the firm (VMS alert, email or job created). */
  openedAt: string;
  /** When the first ranked shortlist was shared with the recruiter, if it has been. */
  firstShortlistAt?: string | null;
  /** Where the order lives in the app. */
  href: string;
}

export function promiseState(order: Order, timeZone: string, now: Date): PromiseState {
  const due = Date.parse(shortlistDueBy(order.openedAt, timeZone));
  if (order.firstShortlistAt) return Date.parse(order.firstShortlistAt) <= due ? 'met' : 'missed';
  if (now.getTime() > due) return 'missed';
  return due - now.getTime() <= AT_RISK_HOURS * 3_600_000 ? 'at-risk' : 'on-track';
}

export interface Scorecard {
  /** "2026-12": the firm-local month the orders opened in. */
  month: string;
  orders: number;
  met: number;
  missed: number;
  open: number;
  atRisk: number;
  /** True once any order this month missed: the firm's next month is free. */
  nextMonthFree: boolean;
}

/** This month's orders, by the month each order opened in the firm's time zone. */
export function scorecard(orders: readonly Order[], timeZone: string, now: Date): Scorecard {
  const month = localDay(now, timeZone).slice(0, 7);
  const mine = orders.filter((o) => localDay(new Date(o.openedAt), timeZone).startsWith(month));
  const states = mine.map((o) => promiseState(o, timeZone, now));
  const n = (s: PromiseState) => states.filter((x) => x === s).length;
  return {
    month,
    orders: mine.length,
    met: n('met'),
    missed: n('missed'),
    open: n('on-track') + n('at-risk'),
    atRisk: n('at-risk'),
    nextMonthFree: n('missed') > 0,
  };
}

/** "3h 20m left", "45m left" or "overdue by 2h". */
export function timeLeft(dueIso: string, now: Date): string {
  const ms = Date.parse(dueIso) - now.getTime();
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const span =
    h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
  return ms >= 0 ? `${span} left` : `overdue by ${span}`;
}

/**
 * Representative orders until a job-order service records when the first shortlist went out.
 * Clients and roles are fictional; times are relative to now so every state has an example.
 */
export function representativeOrders(now: Date, timeZone: string): Order[] {
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  // An order whose deadline is about two hours away. On weekends and holidays nothing can fall
  // due, so the sample order is simply a fresh one then (never a fake miss).
  const dueIn = (openedMs: number) =>
    Date.parse(shortlistDueBy(new Date(openedMs).toISOString(), timeZone)) - now.getTime();
  let soon = now.getTime() - 3_600_000;
  for (let i = 0; i < 72 && dueIn(soon) > 2 * 3_600_000; i++) soon -= 3_600_000;
  if (dueIn(soon) < 0 || dueIn(soon) > 2 * 3_600_000) soon = now.getTime() - 3 * 3_600_000;
  return [
    {
      id: 'ord-java',
      title: 'Senior Java Developer',
      client: 'Northwind',
      openedAt: ago(30),
      firstShortlistAt: ago(26),
      href: '/recruiter/jobs',
    },
    {
      id: 'ord-cloud',
      title: 'Cloud Security Analyst',
      client: 'Fabrikam',
      openedAt: new Date(soon).toISOString(),
      href: '/recruiter/jobs',
    },
    {
      id: 'ord-pm',
      title: 'Technical Project Manager',
      client: 'Contoso',
      openedAt: ago(2),
      href: '/recruiter/jobs',
    },
  ];
}

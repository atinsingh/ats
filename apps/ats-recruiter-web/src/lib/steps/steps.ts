import type { NextStep } from '@jobocate/api-sdk';

/** Next steps with a date (IATS-267). Pure, so the date rules are tested in test/steps.test.ts. */

export const MAX_STEP = 200;

export type StepRow = NextStep & { about?: string; owner?: string };

const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const DAY = 86_400_000;

/** `n` days on, moved to Monday when that lands on a weekend. */
export function workdayIn(today: string, n: number): string {
  const d = new Date(at(today) + n * DAY);
  const over = { 6: 2, 0: 1 }[d.getUTCDay()] ?? 0;
  return new Date(d.getTime() + over * DAY).toISOString().slice(0, 10);
}

/** One-tap dates. Near a weekend two can land on the same Monday, so repeats are dropped. */
export function quickDates(today: string): { label: string; day: string }[] {
  const all = [
    { label: 'Tomorrow', day: workdayIn(today, 1) },
    { label: 'In 3 days', day: workdayIn(today, 3) },
    { label: 'Next week', day: workdayIn(today, 7) },
  ].map((q) =>
    q.label === 'Tomorrow' && q.day !== dayAfter(today) ? { ...q, label: 'Monday' } : q,
  );
  return all.filter((q, i) => all.findIndex((x) => x.day === q.day) === i);
}

const dayAfter = (day: string) => new Date(at(day) + DAY).toISOString().slice(0, 10);

/** "3 days late", "Today", "Tomorrow" or "Fri, Jan 8". */
export function dueText(dueOn: string, today: string): string {
  const n = Math.round((at(dueOn) - at(today)) / DAY);
  if (n < 0) return n === -1 ? '1 day late' : `${-n} days late`;
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return new Date(at(dueOn)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export const isLate = (dueOn: string, today: string) => dueOn < today;

export function stepProblem(body: string, day: string, today: string): string | null {
  if (!body.trim()) return 'Write what happens next.';
  if (!day) return 'Choose a date.';
  if (day < today) return 'Choose today or a later date.';
  return null;
}

export type Holder = { userId: string; name: string; openSteps: number };

/** Who can hand over: everyone holding steps for an admin, otherwise only yourself. */
export function canHandOver(holders: readonly Holder[], me: string, admin: boolean): Holder[] {
  return holders.filter((h) => admin || h.userId === me);
}

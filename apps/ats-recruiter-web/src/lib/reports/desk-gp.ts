/**
 * Gross profit per recruiter (pain 12): what each recruiter's people on assignment earn the firm
 * each week, beside their submittals and starts. Owners buy productivity, so this is the number
 * that shows Insyght paying back. Weekly gross profit is (bill − pay) × 40 hours, before burden.
 * Pure and unit-tested (test/desk-gp.test.ts).
 */

export const HOURS_PER_WEEK = 40;
export const WINDOW_DAYS = 90;

export type GpPlacement = {
  ownerUserId?: string | null;
  startDate: string;
  endDate: string;
  billRate: number;
  payRate: number;
};
export type GpSubmittal = { ownerUserId?: string | null; createdAt: string };

export type RecruiterGp = {
  userId: string | null;
  name: string;
  onAssignment: number;
  weeklyGp: number;
  starts: number;
  submittals: number;
};

const dayNumber = (day: string) => {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
};

export function recruiterGp(
  placements: readonly GpPlacement[],
  submittals: readonly GpSubmittal[],
  names: ReadonlyMap<string, string>,
  today: string,
): RecruiterGp[] {
  const now = dayNumber(today);
  const rows = new Map<string, RecruiterGp>();
  const row = (id: string | null | undefined) => {
    const key = id ?? '';
    let r = rows.get(key);
    if (!r) {
      r = {
        userId: id ?? null,
        name: id ? (names.get(id) ?? 'Teammate') : 'No owner set',
        onAssignment: 0,
        weeklyGp: 0,
        starts: 0,
        submittals: 0,
      };
      rows.set(key, r);
    }
    return r;
  };
  for (const p of placements) {
    const start = dayNumber(p.startDate);
    const end = dayNumber(p.endDate);
    const r = row(p.ownerUserId);
    if (start <= now && now <= end) {
      r.onAssignment += 1;
      r.weeklyGp += (Number(p.billRate) - Number(p.payRate)) * HOURS_PER_WEEK;
    }
    if (start <= now && now - start < WINDOW_DAYS) r.starts += 1;
  }
  for (const s of submittals) {
    const at = dayNumber(s.createdAt);
    if (at <= now && now - at < WINDOW_DAYS) row(s.ownerUserId).submittals += 1;
  }
  return [...rows.values()]
    .filter((r) => r.onAssignment || r.starts || r.submittals)
    .sort((a, b) => b.weeklyGp - a.weeklyGp || a.name.localeCompare(b.name));
}

export const formatMoney = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/**
 * Who in a vault ranking is out on assignment right now (IATS-235). A contractor rolling off soon
 * is the cheapest fill a firm has, so the ranking says so beside the name. It never changes the
 * order: it is information for the recruiter. Dates are firm-local YYYY-MM-DD. No value imports
 * beyond placements helpers, so node --test can load this file directly.
 */
import { ENDING_DAYS, daysBetween, formatDate } from '../placements/placements.ts';

export type AssignmentRow = { candidateProfileId: string; startDate: string; endDate: string };
export type AssignmentNote = { label: string; tone: 'ok' | 'muted' };

/**
 * One note per person, from the placement that matters most: one rolling off soon, else the
 * current one, else one about to start. Past placements say nothing.
 */
export function assignmentNotes(rows: readonly AssignmentRow[], today: string): Record<string, AssignmentNote> {
  const best = new Map<string, { rank: number; note: AssignmentNote; end: string }>();
  for (const p of rows) {
    const left = daysBetween(today, p.endDate);
    if (left < 0) continue;
    let rank: number;
    let note: AssignmentNote;
    if (daysBetween(today, p.startDate) > 0) {
      rank = 3;
      note = { label: `Starting an assignment ${formatDate(p.startDate)}`, tone: 'muted' };
    } else if (left <= ENDING_DAYS) {
      rank = 1;
      note = {
        label: left === 0 ? 'Assignment ends today: ready to redeploy' : `Assignment ends in ${left} ${left === 1 ? 'day' : 'days'}: ready to redeploy`,
        tone: 'ok',
      };
    } else {
      rank = 2;
      note = { label: `On assignment until ${formatDate(p.endDate)}`, tone: 'muted' };
    }
    const seen = best.get(p.candidateProfileId);
    // A later placement outranks an earlier one of the same kind: it is the one they are on.
    if (!seen || rank < seen.rank || (rank === seen.rank && p.endDate > seen.end)) {
      best.set(p.candidateProfileId, { rank, note, end: p.endDate });
    }
  }
  return Object.fromEntries([...best].map(([id, v]) => [id, v.note]));
}

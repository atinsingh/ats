/** Instant candidate search for the recruiter list. Pure, so it is unit-tested. */

export interface CandidateRow {
  id: string;
  fullName: string;
  email: string;
  headline?: string | null;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const byName = (a: CandidateRow, b: CandidateRow) =>
  fold(a.fullName).localeCompare(fold(b.fullName));

/**
 * Every word of the query must appear in the name, headline or email (case- and
 * accent-insensitive). Candidates whose name matches every word come first, then by name.
 */
export function searchCandidates<C extends CandidateRow>(rows: readonly C[], query: string): C[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows].sort(byName);
  return rows
    .map((row) => {
      const name = fold(row.fullName);
      const all = `${name} ${fold(row.headline ?? '')} ${fold(row.email)}`;
      if (!words.every((w) => all.includes(w))) return null;
      return { row, rank: words.every((w) => name.includes(w)) ? 0 : 1 };
    })
    .filter((x): x is { row: C; rank: number } => x !== null)
    .sort((a, b) => a.rank - b.rank || byName(a.row, b.row))
    .map((x) => x.row);
}

/**
 * How many other people share each person's name (case- and accent-insensitive, spaces ignored),
 * keyed by id. People with a unique name are left out, so a missing key means "no one else".
 */
export function sameNameOthers(rows: readonly CandidateRow[]): Map<string, number> {
  const key = (r: CandidateRow) => fold(r.fullName).replace(/\s+/g, ' ').trim();
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), r.id]);
  }
  const out = new Map<string, number>();
  for (const ids of groups.values()) {
    if (ids.length > 1) for (const id of ids) out.set(id, ids.length - 1);
  }
  return out;
}

/**
 * "Dana Carter" is "D. C.": the first letter of the first and last word, composed first so a
 * decomposed Hangul name gives its syllable. Mirrors application-service NameMask.initials; both
 * are tested against packages/shared-contracts/fixtures/name-initials.json. Pure, no imports.
 */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').normalize('NFC').trim().split(/\s+/).filter(Boolean);
  const ends = parts.length < 2 ? parts : [parts[0]!, parts.at(-1)!];
  return ends
    .map((w) => [...w].find((c) => /\p{L}/u.test(c)))
    .filter((c): c is string => Boolean(c))
    .map((c) => `${c.toUpperCase()}.`)
    .join(' ');
}

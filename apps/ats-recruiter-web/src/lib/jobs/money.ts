/** "120,000" or "$95,500.50" as cents. Throws on anything else, so a typo is never dropped. */
export function toCents(typed: string | undefined): number | undefined {
  if (!typed) return undefined;
  const plain = typed.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) {
    throw new Error(`"${typed}" is not an amount. Write it like 120,000.`);
  }
  return Math.round(Number(plain) * 100);
}

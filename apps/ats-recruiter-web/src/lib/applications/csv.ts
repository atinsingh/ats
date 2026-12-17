/**
 * One CSV cell. Quotes when needed and neutralises spreadsheet formulas (a cell that starts with
 * = + - @, tab or carriage return), because names and cities come from applicants.
 */
export function csvCell(v: string): string {
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

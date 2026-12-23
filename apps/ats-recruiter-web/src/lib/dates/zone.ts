/**
 * A time zone this browser or server can read, else UTC. A stored zone it cannot read must never
 * break the page that shows the date (IATS-271).
 */
export function safeZone(zone: string | null | undefined): string {
  if (!zone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}

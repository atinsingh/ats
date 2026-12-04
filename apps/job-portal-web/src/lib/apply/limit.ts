/**
 * Slows down scripted applications on the public apply form (IATS-231). A fixed window per
 * key, kept in this server's memory: enough to stop one script flooding a firm's vault, not a
 * replacement for an edge firewall. No value imports so node --test can load this file directly.
 */

export type Limiter = {
  /** True when this attempt is allowed; false when the key has used its attempts for now. */
  take(key: string, now?: number): boolean;
};

export function createLimiter(max: number, windowMs: number, maxKeys = 10_000): Limiter {
  const hits = new Map<string, { start: number; count: number }>();
  return {
    take(key, now = Date.now()) {
      const seen = hits.get(key);
      if (!seen || now - seen.start >= windowMs) {
        if (hits.size >= maxKeys) {
          for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
          // Still full after clearing old windows: forget the oldest rather than grow forever.
          if (hits.size >= maxKeys) hits.delete(hits.keys().next().value as string);
        }
        hits.set(key, { start: now, count: 1 });
        return true;
      }
      if (seen.count >= max) return false;
      seen.count += 1;
      return true;
    },
  };
}

/** The visitor's address as the edge proxy saw it: the first X-Forwarded-For hop, else unknown. */
export function clientAddress(forwardedFor: string | null, realIp: string | null): string {
  const first = forwardedFor?.split(',')[0]?.trim();
  return first || realIp?.trim() || 'unknown';
}

/** A hidden form field people never see; a filled one means a script filled every box. */
export const HONEYPOT_FIELD = 'website';

export function looksScripted(honeypotValue: string): boolean {
  return honeypotValue.trim().length > 0;
}

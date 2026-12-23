/**
 * IATS-273: the one rule every chase, pause and reminder suggestion goes through (AI Recruiter,
 * Today, My desk, shortlist links, the Submittals list). Insyght never suggests chasing a client
 * while a reply or a logged call is waiting on the recruiter, or a decision was recorded since the
 * last thing sent: that would chase an answer the client already gave. No value imports, so it is
 * safe in server and browser code and in node tests.
 */

export type ChaseHold = {
  /** A submittal or shortlist link with a waiting reply, call or recorded decision (server). */
  replyWaiting?: boolean | null;
  /** How many such replies an order or desk has. */
  repliesWaiting?: number | null;
  /** The latest email from Insyght failed or bounced: chasing would chase mail never received. */
  sendFailed?: boolean | null;
};

export function canChase(h: ChaseHold): boolean {
  if (h.replyWaiting) return false;
  if (h.sendFailed) return false;
  if (h.repliesWaiting != null && h.repliesWaiting > 0) return false;
  return true;
}

/** `GET /api/v1/mail/waiting`, or null when mail is not set up or could not be read. */
export type MailWaiting = { repliesWaiting: number; submittalIds: string[]; failedSends?: number };

/**
 * Marks rows the server says have a reply waiting, in case a list was read before the reply came
 * in. Never clears a hold the row already has.
 */
export function withWaiting<T extends { id: string; replyWaiting?: boolean }>(
  rows: readonly T[],
  waiting: MailWaiting | null,
): T[] {
  if (!waiting || waiting.submittalIds.length === 0) return [...rows];
  // Only replyWaiting is set here; a failed send comes on the row itself (sendFailed).
  const held = new Set(waiting.submittalIds);
  return rows.map((r) => (held.has(r.id) && !r.replyWaiting ? { ...r, replyWaiting: true } : r));
}

/**
 * Replies to confirm: the live count when the mail service answered, otherwise the page's sample
 * count where it already shows samples, otherwise unknown (null). Never a made-up zero.
 */
export function waitingCount(
  live: MailWaiting | null,
  sample: number | null = null,
): { count: number | null; live: boolean } {
  if (live) return { count: Math.max(0, Math.floor(live.repliesWaiting)), live: true };
  return { count: sample, live: false };
}

/** Accepts only a well-formed answer from the service. */
export function parseWaiting(body: unknown): MailWaiting | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { repliesWaiting?: unknown; submittalIds?: unknown; failedSends?: unknown };
  if (typeof b.repliesWaiting !== 'number' || !Number.isFinite(b.repliesWaiting)) return null;
  const ids = Array.isArray(b.submittalIds)
    ? b.submittalIds.filter((x): x is string => typeof x === 'string')
    : [];
  const failed =
    typeof b.failedSends === 'number' && Number.isFinite(b.failedSends) && b.failedSends > 0
      ? Math.floor(b.failedSends)
      : 0;
  return { repliesWaiting: b.repliesWaiting, submittalIds: ids, failedSends: failed };
}

/** The Today and desk line for replies to confirm, or null when there are none or it is unknown. */
export function waitingLine(
  count: number | null,
): { title: string; detail: string; href: string } | null {
  if (!count || count <= 0) return null;
  return {
    title: `${count} client ${count === 1 ? 'reply' : 'replies'} to confirm`,
    detail: 'Replies to submittals sent from Insyght, forwarded mail and logged calls.',
    href: '/recruiter/submittals/replies',
  };
}

/** The Today line for emails that could not be delivered, or null with none or unknown. */
export function failedSendsLine(
  waiting: MailWaiting | null,
): { title: string; detail: string; href: string } | null {
  const n = waiting?.failedSends ?? 0;
  if (n <= 0) return null;
  return {
    title: `${n} ${n === 1 ? 'email' : 'emails'} could not be delivered`,
    detail: 'Submittals sent from Insyght that failed or bounced. Nothing reached the client.',
    href: '/recruiter/submittals',
  };
}

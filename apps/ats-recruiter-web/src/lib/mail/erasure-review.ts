import type { ErasureReviewItem } from '@jobocate/api-sdk';

/**
 * IATS-273: mail that may still name someone who asked to be erased, where the match was not sure
 * enough to delete on its own. A firm administrator deletes, redacts or dismisses each one. Pure
 * helpers, unit-tested in test/erasure-review.test.ts.
 */

export const REASON_TEXT: Record<ErasureReviewItem['reason'], string> = {
  name_only: 'Names someone who asked to be erased, by name only',
  weak_name: 'Short or single-word name: check by hand',
  excluded_address: "Matches an erased person's address on your own domain or a client contact",
  bulk_delete: 'Many messages matched: redacted, not deleted, until you confirm',
};

export const reasonText = (reason: string): string =>
  (REASON_TEXT as Record<string, string>)[reason] ?? 'Check this message by hand';

export const NOT_ADMIN = 'Only an administrator can review these.';

/** Oldest first, so nothing waits longest. */
export function sortReview(rows: readonly ErasureReviewItem[]): ErasureReviewItem[] {
  return [...rows].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
}

/** The page's state from the list call: rows, not allowed (403), or could not be read. */
export function reviewState(
  status: number,
  rows: unknown,
): { kind: 'rows'; rows: ErasureReviewItem[] } | { kind: 'forbidden' } | { kind: 'error' } {
  if (status === 403) return { kind: 'forbidden' };
  if (status >= 200 && status < 300 && Array.isArray(rows)) {
    return { kind: 'rows', rows: sortReview(rows as ErasureReviewItem[]) };
  }
  return { kind: 'error' };
}

/** The count for Today, or null when it is not allowed, missing or malformed. Never a made-up zero. */
export function parseCount(status: number, body: unknown): number | null {
  if (status < 200 || status >= 300 || !body || typeof body !== 'object') return null;
  const c = (body as { count?: unknown }).count;
  return typeof c === 'number' && Number.isFinite(c) && c >= 0 ? Math.floor(c) : null;
}

/** The Today line, or null when there is nothing to check or the count is unknown. */
export function erasureLine(
  count: number | null,
): { title: string; detail: string; href: string } | null {
  if (!count || count <= 0) return null;
  return {
    title: `${count} ${count === 1 ? 'message' : 'messages'} to check after an erasure`,
    detail: 'Mail that may still name someone who asked to be erased. An administrator decides.',
    href: '/recruiter/settings/erasure-review',
  };
}

export type ReviewAction = 'delete' | 'redact' | 'dismiss';

/** Delete cannot be undone, so it asks first. */
export const needsConfirm = (a: ReviewAction) => a === 'delete';

/** The service's answer to an action in words. */
export function actionErrorText(status: number): string {
  if (status === 403) return NOT_ADMIN;
  if (status === 404) return 'This message was already dealt with.';
  return 'It could not be saved. Try again.';
}

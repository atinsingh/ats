import Link from 'next/link';

import { RecruiterShell } from '../../../../components/RecruiterShell';
import { ErasureReviewBoard } from '../../../../components/privacy/ErasureReviewBoard';
import { NOT_ADMIN, reviewState } from '../../../../lib/mail/erasure-review';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

/**
 * IATS-273: after a person is erased, mail that may still name them but did not match surely
 * enough to delete on its own. Firm administrators only; the service answers 403 to anyone else.
 */
export default async function ErasureReviewPage() {
  const cfg = await readRecruiterConfig();
  let state: ReturnType<typeof reviewState> = { kind: 'error' };
  if (cfg.applicationServiceUrl) {
    try {
      const res = await fetch(
        `${cfg.applicationServiceUrl.replace(/\/$/, '')}/api/v1/mail/erasure-review`,
        { headers: cfg.headers, cache: 'no-store' },
      );
      state = reviewState(res.status, res.ok ? await res.json() : null);
    } catch {
      state = { kind: 'error' };
    }
  }
  return (
    <RecruiterShell
      title="Mail to check after an erasure"
      subtitle="Messages that may still name someone who asked to be erased. Delete, redact or keep each one."
    >
      <div className="flex max-w-4xl flex-col gap-4">
        <Link href="/recruiter/settings" className="text-sm text-muted-foreground hover:underline">
          ← Settings
        </Link>
        {state.kind === 'forbidden' ? (
          <p role="alert" className="rounded-lg bg-muted px-4 py-3 text-sm">
            {NOT_ADMIN}
          </p>
        ) : state.kind === 'error' ? (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
            The messages could not be loaded. Try again in a minute.
          </p>
        ) : (
          <ErasureReviewBoard
            apiBase={cfg.browser.application}
            tenantId={cfg.tenantId}
            rows={state.rows}
          />
        )}
      </div>
    </RecruiterShell>
  );
}

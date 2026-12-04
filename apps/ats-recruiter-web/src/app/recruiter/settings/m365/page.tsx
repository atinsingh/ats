import Link from 'next/link';
import type { M365Status } from '@jobocate/api-sdk';

import { RecruiterShell } from '../../../../components/RecruiterShell';
import { m365ErrorText } from '../../../../lib/m365/m365';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { M365Connect } from './m365-connect';

export const dynamic = 'force-dynamic';

/**
 * Connect the recruiter's own Microsoft 365 mailbox (IATS-249). This page is also the redirect
 * address Microsoft returns to: a code and state on the address finish the sign-in.
 */
export default async function M365Page({
  searchParams,
}: {
  searchParams: Promise<{
    code?: string;
    state?: string;
    error?: string;
    error_description?: string;
  }>;
}) {
  const sp = await searchParams;
  const cfg = await readRecruiterConfig();
  const base = cfg.applicationServiceUrl?.replace(/\/$/, '') ?? null;
  let status: M365Status | null = null;
  let problem: string | null = null;
  let justConnected = false;

  if (base && sp.error) {
    problem = 'Microsoft sign-in was cancelled or refused. Nothing was connected.';
  } else if (base && sp.code && sp.state) {
    try {
      const res = await fetch(`${base}/api/v1/m365/connect/complete`, {
        method: 'POST',
        headers: { ...cfg.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: sp.code, state: sp.state }),
        cache: 'no-store',
      });
      if (res.ok) {
        status = (await res.json()) as M365Status;
        justConnected = true;
      } else {
        problem = m365ErrorText(res.status, await res.text());
      }
    } catch {
      problem = 'The mail service could not be reached. Try again.';
    }
  }
  if (base && !status) {
    try {
      const res = await fetch(`${base}/api/v1/m365`, { headers: cfg.headers, cache: 'no-store' });
      if (res.ok) status = (await res.json()) as M365Status;
    } catch {
      status = null;
    }
  }

  return (
    <RecruiterShell
      hideNewJob
      title="Microsoft 365 mailbox"
      subtitle="Send approved candidate emails from your own Outlook mailbox, and see interviewers' free and busy times when scheduling."
    >
      <div className="flex max-w-2xl flex-col gap-4">
        <Link href="/recruiter/settings" className="text-sm text-muted-foreground hover:underline">
          ← Settings
        </Link>
        {problem ? (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
            {problem}
          </p>
        ) : null}
        {justConnected ? (
          <p className="rounded-lg bg-success-soft px-4 py-3 text-sm text-success">
            Connected. Your mailbox is ready.
          </p>
        ) : null}
        {status === null ? (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
            The mail service could not be reached. Try again in a minute.
          </p>
        ) : !status.available ? (
          <p className="rounded-xl bg-card p-5 text-sm text-muted-foreground shadow-card">
            Microsoft 365 is not set up for your firm yet. An administrator adds the Azure app
            details first.
          </p>
        ) : (
          <M365Connect apiBase={cfg.browser.application} tenantId={cfg.tenantId} status={status} />
        )}
        <section className="rounded-xl bg-card p-5 text-sm text-muted-foreground shadow-card">
          <h2 className="text-base font-semibold text-foreground">What this allows</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Send a candidate email only after a person approves the draft and presses Send. AI
              never sends.
            </li>
            <li>
              Read free and busy times for scheduling. We never read your messages or write to your
              calendar.
            </li>
            <li>Disconnect at any time here, or remove the app in your Microsoft account.</li>
          </ul>
        </section>
      </div>
    </RecruiterShell>
  );
}

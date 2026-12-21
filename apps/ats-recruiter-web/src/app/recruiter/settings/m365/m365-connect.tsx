'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type M365Status } from '@jobocate/api-sdk';

import { m365ErrorText } from '../../../../lib/m365/m365';

export function M365Connect({
  apiBase,
  tenantId,
  status,
}: {
  apiBase: string;
  tenantId: string;
  status: M365Status;
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (err) {
      setProblem(
        err instanceof JobocateHttpError
          ? m365ErrorText(err.status, err.body)
          : 'Something went wrong. Try again.',
      );
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="m365-status" className="rounded-xl bg-card p-5 shadow-card">
      <h2 id="m365-status" className="text-base font-semibold">
        {status.connected ? `Connected as ${status.mailbox}` : 'Not connected'}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {status.connected
          ? 'Approved candidate emails go out from this mailbox and appear in your Sent Items.'
          : "You sign in on Microsoft's own page. We never see your password."}
      </p>
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      <div className="mt-4">
        {status.connected ? (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await client.m365.disconnect();
                setBusy(false);
                router.refresh();
              })
            }
            className="rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-60"
          >
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { url } = await client.m365.connect();
                window.location.assign(url);
              })
            }
            className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
          >
            {busy ? 'Opening Microsoft…' : 'Connect Microsoft 365'}
          </button>
        )}
      </div>
    </section>
  );
}

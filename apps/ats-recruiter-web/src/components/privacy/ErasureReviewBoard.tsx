'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type ErasureReviewItem } from '@jobocate/api-sdk';
import { Badge, Button, Card } from '@jobocate/ui';

import {
  actionErrorText,
  needsConfirm,
  reasonText,
  type ReviewAction,
} from '../../lib/mail/erasure-review';
import { ROUTE_LABEL } from '../../lib/mail/mail';

const ACTIONS: [ReviewAction, string][] = [
  ['delete', 'Delete'],
  ['redact', 'Redact'],
  ['dismiss', 'Keep as is'],
];

/** Each message with why it was flagged, and the administrator's three choices. */
export function ErasureReviewBoard({
  apiBase,
  tenantId,
  rows,
}: {
  apiBase: string;
  tenantId: string;
  rows: ErasureReviewItem[];
}) {
  const router = useRouter();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [left, setLeft] = useState(rows);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function act(item: ErasureReviewItem, action: ReviewAction) {
    if (
      needsConfirm(action) &&
      !window.confirm('Delete this message for good? This cannot be undone.')
    ) {
      return;
    }
    setBusy(item.id);
    setError(null);
    try {
      const res = await api.mail.erasureReview.act(item.id, action);
      setLeft((all) => all.filter((r) => r.id !== item.id));
      setStatus(`Done. ${res.remaining} left to check.`);
      router.refresh();
    } catch (e) {
      const code = e instanceof JobocateHttpError ? e.status : 0;
      if (code === 404) setLeft((all) => all.filter((r) => r.id !== item.id));
      setError({ id: item.id, text: actionErrorText(code) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {status ?? ''}
      </p>
      {left.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Nothing to check. Mail that names an erased person by address on a thread is deleted
          automatically; only unsure matches come here.
        </Card>
      ) : (
        <ul className="flex flex-col gap-4" aria-label="Messages to check">
          {left.map((m) => (
            <li key={m.id}>
              <Card className="flex flex-col gap-2 p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold">{m.subject ?? 'No subject'}</h2>
                  <span className="text-caption text-muted-foreground">
                    {new Date(m.receivedAt).toLocaleString('en-GB')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-caption">
                  <Badge variant="outline">{ROUTE_LABEL[m.route] ?? m.route}</Badge>
                  {m.fromAddress ? (
                    <span className="text-muted-foreground">From {m.fromAddress}</span>
                  ) : null}
                </div>
                <p className="font-medium">Why: {reasonText(m.reason)}</p>
                {m.bodyText ? (
                  <details>
                    <summary className="cursor-pointer text-muted-foreground">
                      Show the message
                    </summary>
                    <pre className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-sans">
                      {m.bodyText}
                    </pre>
                  </details>
                ) : (
                  <p className="text-muted-foreground">The message text is already redacted.</p>
                )}
                {error?.id === m.id ? (
                  <p role="alert" className="text-danger">
                    {error.text}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {ACTIONS.map(([action, label]) => (
                    <Button
                      key={action}
                      size="sm"
                      variant={action === 'delete' ? 'destructive' : 'outline'}
                      disabled={busy !== null}
                      onClick={() => act(m, action)}
                    >
                      {busy === m.id ? 'Saving…' : label}
                      <span className="sr-only"> {m.subject ?? 'this message'}</span>
                    </Button>
                  ))}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

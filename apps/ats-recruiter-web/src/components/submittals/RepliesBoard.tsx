'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type InboundMail } from '@jobocate/api-sdk';
import { Badge, Button, Card, Textarea } from '@jobocate/ui';

import {
  DECISION_LABEL,
  ROUTE_LABEL,
  authSummary,
  authWarning,
  confirmBody,
  reviewMode,
  oneClickAllowed,
  choiceFrom,
  confidenceLabel,
  confirmProblem,
  exportHref,
  mailErrorText,
  notADecision,
  sortInbound,
  type ConfirmChoice,
} from '../../lib/mail/mail';
import type { PassReason } from '../../lib/submittals/submittals';
import { PassReasonFields } from './PassReasonFields';
import type { ApiTarget } from './RecordReply';
import { ThreadReply } from './ThreadReply';

export type SubmittalOption = { id: string; label: string };

/**
 * IATS-273: client replies that reached Insyght, and logged calls, waiting for a person. The AI's
 * reading is a proposal only: a person confirms every decision, or dismisses the reply.
 */
export function RepliesBoard({
  api,
  inbound,
  submittals,
}: {
  api: ApiTarget;
  inbound: InboundMail[];
  /** Open submittals by id, for replies that are not on a thread. */
  submittals: SubmittalOption[];
}) {
  const rows = sortInbound(inbound);
  const names = new Map(submittals.map((s) => [s.id, s.label]));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        <a href={exportHref(api.apiBase)} className="font-semibold text-primary hover:underline">
          Download the decision audit (CSV)
        </a>
        <span className="text-muted-foreground">
          {' '}
          · one row per recorded decision, with its channel and whether it was captured before the
          next daily queue
        </span>
      </p>
      {rows.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          No replies are waiting. Replies to submittals sent from Insyght, mail forwarded to your
          decisions address and logged calls appear here.
        </Card>
      ) : (
        <ul className="flex flex-col gap-4" aria-label="Replies waiting for you">
          {rows.map((m) => (
            <li key={m.id}>
              <ReplyCard mail={m} api={api} submittals={submittals} names={names} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReplyCard({
  mail,
  api: target,
  submittals,
  names,
}: {
  mail: InboundMail;
  api: ApiTarget;
  submittals: SubmittalOption[];
  names: Map<string, string>;
}) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: target.apiBase, getTenantId: () => target.tenantId }),
    [target.apiBase, target.tenantId],
  );
  // A sender warning, low confidence or no thread always means the full review form.
  // Worked out on every render, so a reply that loses one click (a refresh with a warning) shows
  // the form at once.
  const oneClick = oneClickAllowed(mail);
  const [userOpenedReview, setUserOpenedReview] = useState(false);
  const reviewing = reviewMode(mail, userOpenedReview);
  const warning = authWarning(mail);
  const [choice, setChoice] = useState<ConfirmChoice>(() => choiceFrom(mail));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const auto = notADecision(mail);
  const auth = authSummary(mail);
  const proposal = mail.proposal;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (e) {
      setError(
        e instanceof JobocateHttpError
          ? mailErrorText(e.status, e.body)
          : 'It could not be saved. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  /** `viaReview`: the review form was shown and this is its submit. */
  function confirm(c: ConfirmChoice, viaReview: boolean) {
    const bad = confirmProblem(mail, c);
    const body = bad ? null : confirmBody(mail, c, viaReview);
    if (!body) {
      setUserOpenedReview(true);
      setError(bad ?? 'Review this reply before confirming it.');
      return;
    }
    void run(() => api.mail.confirm(mail.id, body));
  }

  return (
    <Card className="flex flex-col gap-3 p-4" aria-labelledby={`${id}-from`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`${id}-from`} className="text-base font-semibold">
          {mail.fromName ? `${mail.fromName} ` : ''}
          <span className="font-normal text-muted-foreground">{mail.fromAddress}</span>
        </h2>
        <span className="text-caption text-muted-foreground">
          {new Date(mail.receivedAt).toLocaleString('en-GB')}
        </span>
      </div>
      <div className="flex flex-wrap gap-2 text-caption">
        <Badge variant="outline">{ROUTE_LABEL[mail.route]}</Badge>
        {mail.submittalId ? (
          <Badge variant="outline">{names.get(mail.submittalId) ?? 'Submittal on record'}</Badge>
        ) : null}
        {auto ? <Badge variant="outline">{mail.bounce ? 'Bounce' : 'Auto-reply'}</Badge> : null}
        <span className={auth.warning ? 'font-medium text-warning' : 'text-muted-foreground'}>
          {auth.text}
        </span>
      </div>
      {mail.subject ? <p className="text-sm font-medium">{mail.subject}</p> : null}
      {mail.bodyText ? (
        <details open={warning !== null}>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Show the message
          </summary>
          <pre className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-sm">
            {mail.bodyText}
          </pre>
        </details>
      ) : (
        <p className="text-sm text-muted-foreground">
          The message text has been deleted (kept 90 days).
        </p>
      )}
      {auto ? (
        <p className="text-sm">{auto}</p>
      ) : mail.proposalStatus === 'PENDING' ? (
        <p className="text-sm text-muted-foreground">Insyght is reading this reply…</p>
      ) : proposal ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <p>
            <span className="font-medium">Suggested: {DECISION_LABEL[proposal.decision]}</span>
            {proposal.decision === 'PASS' && proposal.passReason
              ? ` (${proposal.passReason.toLowerCase()})`
              : ''}
            <span className="text-muted-foreground">
              {' '}
              · {confidenceLabel(proposal.confidence)} confidence · a suggestion, you decide
            </span>
          </p>
          {proposal.span ? (
            <blockquote className="mt-2 border-l-2 border-border pl-3 italic">
              “{proposal.span}”
            </blockquote>
          ) : null}
        </div>
      ) : null}

      {reviewing ? (
        <div className="flex flex-col gap-3 rounded-md bg-muted/40 p-3">
          {!mail.submittalId ? (
            <label htmlFor={`${id}-sub`} className="text-sm">
              Which submittal is this about?
              <select
                id={`${id}-sub`}
                className="mt-1 block min-h-target w-full rounded-md border border-border bg-background px-2 text-sm"
                value={choice.submittalId}
                onChange={(e) => setChoice({ ...choice, submittalId: e.target.value })}
              >
                <option value="">Choose a submittal</option>
                {submittals.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <fieldset className="flex flex-col">
            <legend className="text-sm font-medium">What did the client decide?</legend>
            {(['INTERVIEW', 'PASS', 'QUESTION'] as const).map((d) => (
              <label key={d} className="flex min-h-target items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`${id}-decision`}
                  checked={choice.decision === d}
                  onChange={() => setChoice({ ...choice, decision: d })}
                />
                {DECISION_LABEL[d]}
              </label>
            ))}
          </fieldset>
          {choice.decision === 'PASS' ? (
            <PassReasonFields
              value={choice.passReason as PassReason | ''}
              onChange={(r) => setChoice({ ...choice, passReason: r })}
            />
          ) : null}
          {warning ? (
            <label className="flex min-h-target items-start gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="mt-1"
                checked={choice.acknowledged}
                onChange={(e) => setChoice({ ...choice, acknowledged: e.target.checked })}
              />
              {warning === 'failed'
                ? 'The sender checks failed. I have checked this really came from the client.'
                : 'The sender could not be verified. I have checked this really came from the client.'}
            </label>
          ) : null}
          <label htmlFor={`${id}-note`} className="text-sm">
            Note
            <Textarea
              id={`${id}-note`}
              className="mt-1"
              rows={2}
              maxLength={280}
              value={choice.note}
              onChange={(e) => setChoice({ ...choice, note: e.target.value })}
            />
          </label>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {!reviewing && oneClick && proposal && proposal.decision !== 'OTHER' ? (
          <>
            <Button disabled={busy} onClick={() => confirm(choiceFrom(mail), false)}>
              Confirm: {DECISION_LABEL[proposal.decision]}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setUserOpenedReview(true)}>
              Change
            </Button>
          </>
        ) : !auto ? (
          <Button disabled={busy} onClick={() => confirm(choice, true)}>
            {busy ? 'Saving…' : 'Confirm decision'}
          </Button>
        ) : null}
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => run(() => api.mail.dismiss(mail.id))}
        >
          {auto ? 'Done' : 'Not a decision'}
        </Button>
      </div>
      {mail.threadId && !auto ? (
        <ThreadReply apiBase={target.apiBase} tenantId={target.tenantId} threadId={mail.threadId} />
      ) : null}
    </Card>
  );
}

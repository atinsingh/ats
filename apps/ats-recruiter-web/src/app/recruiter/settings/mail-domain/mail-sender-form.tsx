'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type MailSender } from '@jobocate/api-sdk';
import { Button, Input } from '@jobocate/ui';

import { copyToProblem, localPartProblem, mailErrorText } from '../../../../lib/mail/mail';

function zones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return ['UTC'];
  }
}

/** The recruiter's own sending address on the reply subdomain. */
export function MailSenderForm({
  apiBase,
  tenantId,
  sender,
  domain,
  replySubdomain,
}: {
  apiBase: string;
  tenantId: string;
  sender: MailSender | null;
  domain: string;
  replySubdomain: string;
}) {
  const router = useRouter();
  const id = useId();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [localPart, setLocalPart] = useState(sender?.localPart ?? '');
  const [displayName, setDisplayName] = useState(sender?.displayName ?? '');
  const [copyTo, setCopyTo] = useState(sender?.copyTo ?? '');
  const [timeZone, setTimeZone] = useState(
    sender?.timeZone ??
      (typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const allZones = useMemo(zones, []);

  async function save() {
    const bad =
      localPartProblem(localPart) ??
      (displayName.trim() && !/[\r\n<>"]/.test(displayName)
        ? null
        : 'Add your name, as clients see it.') ??
      copyToProblem(copyTo, domain) ??
      (allZones.includes(timeZone) || timeZone === 'UTC'
        ? null
        : 'Choose your time zone from the list.');
    if (bad) {
      setProblem(bad);
      return;
    }
    setBusy(true);
    setProblem(null);
    setSaved(false);
    try {
      await client.mail.saveSender({
        localPart: localPart.trim().toLowerCase(),
        displayName: displayName.trim(),
        copyTo: copyTo.trim(),
        timeZone,
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setProblem(
        err instanceof JobocateHttpError
          ? mailErrorText(err.status, err.body)
          : 'Something went wrong. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-sender`} className="rounded-xl bg-card p-5 shadow-card">
      <h2 id={`${id}-sender`} className="text-base font-semibold">
        Your sending address
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {sender?.address
          ? `Clients see your submittals from ${sender.address}.`
          : `Choose the address your submittals come from, on ${replySubdomain}.`}{' '}
        A copy of each one goes to your own mailbox, with a link to reply in Insyght.
      </p>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor={`${id}-local`} className="text-sm">
          Address before @{replySubdomain}
          <Input
            id={`${id}-local`}
            className="mt-1"
            value={localPart}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setLocalPart(e.target.value)}
            placeholder="jane.doe"
          />
        </label>
        <label htmlFor={`${id}-name`} className="text-sm">
          Your name
          <Input
            id={`${id}-name`}
            className="mt-1"
            value={displayName}
            maxLength={80}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Jane Doe"
          />
        </label>
        <label htmlFor={`${id}-copy`} className="text-sm">
          Send copies to (your own address at {domain})
          <Input
            id={`${id}-copy`}
            type="email"
            className="mt-1"
            value={copyTo}
            onChange={(e) => setCopyTo(e.target.value)}
            placeholder={`jane@${domain}`}
          />
        </label>
        <label htmlFor={`${id}-zone`} className="text-sm">
          Your time zone (for the daily queue)
          <Input
            id={`${id}-zone`}
            className="mt-1"
            list={`${id}-zones`}
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
          />
          <datalist id={`${id}-zones`}>
            {allZones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </label>
        <div className="sm:col-span-2">
          {problem ? (
            <p role="alert" className="mb-2 text-sm text-danger">
              {problem}
            </p>
          ) : null}
          {saved ? (
            <p role="status" className="mb-2 text-sm text-success">
              Saved.
            </p>
          ) : null}
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save address'}
          </Button>
        </div>
      </form>
    </section>
  );
}

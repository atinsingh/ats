'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type MailDomain } from '@jobocate/api-sdk';
import { Button, Input } from '@jobocate/ui';

import {
  PURPOSE_LABEL,
  domainProblem,
  mailErrorText,
  normaliseDomain,
} from '../../../../lib/mail/mail';

const STATUS_TEXT: Record<MailDomain['status'], string> = {
  PENDING: 'Waiting for DNS records',
  VERIFIED: 'Verified: sending is on',
  FAILED: 'Some records are missing or wrong',
};

export function MailDomainSetup({
  apiBase,
  tenantId,
  domain,
}: {
  apiBase: string;
  tenantId: string;
  domain: MailDomain | null;
}) {
  const router = useRouter();
  const id = useId();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await action();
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

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied(null);
    }
  }

  if (!domain) {
    return (
      <section aria-labelledby={`${id}-add`} className="rounded-xl bg-card p-5 shadow-card">
        <h2 id={`${id}-add`} className="text-base font-semibold">
          Add your agency domain
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The domain on your website and email, such as acme-recruiting.co.uk. Only your firm&apos;s
          administrators can add it.
        </p>
        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const bad = domainProblem(value);
            if (bad) {
              setProblem(bad);
              return;
            }
            void run(async () => {
              await client.mail.registerDomain(normaliseDomain(value));
            });
          }}
        >
          <label htmlFor={`${id}-domain`} className="flex-1 text-sm">
            Domain
            <Input
              id={`${id}-domain`}
              className="mt-1"
              value={value}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setValue(e.target.value)}
              placeholder="acme-recruiting.co.uk"
            />
          </label>
          <Button type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add domain'}
          </Button>
        </form>
        {problem ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {problem}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section aria-labelledby={`${id}-records`} className="rounded-xl bg-card p-5 shadow-card">
      <h2 id={`${id}-records`} className="text-base font-semibold">
        {domain.domain}
      </h2>
      <p className="mt-1 text-sm">
        <span className="font-medium">{STATUS_TEXT[domain.status]}</span>
        {domain.lastCheckedAt ? (
          <span className="text-muted-foreground">
            {' '}
            · last checked {new Date(domain.lastCheckedAt).toLocaleString('en-GB')}
          </span>
        ) : null}
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Add these records at your DNS provider, then press Verify. Replies come to{' '}
        <code>{domain.replySubdomain}</code>; your main mailbox is not changed.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">DNS records to add for {domain.domain}</caption>
          <thead className="text-caption text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-3 font-semibold">
                What it does
              </th>
              <th scope="col" className="py-2 pr-3 font-semibold">
                Type
              </th>
              <th scope="col" className="py-2 pr-3 font-semibold">
                Name
              </th>
              <th scope="col" className="py-2 pr-3 font-semibold">
                Value
              </th>
              <th scope="col" className="py-2 font-semibold">
                Check
              </th>
            </tr>
          </thead>
          <tbody>
            {domain.records.map((r) => {
              const key = `${r.purpose}-${r.name}`;
              return (
                <tr key={key} className="border-t border-border align-top">
                  <td className="py-2 pr-3">{PURPOSE_LABEL[r.purpose]}</td>
                  <td className="py-2 pr-3">{r.type}</td>
                  <td className="py-2 pr-3">
                    <code className="break-all">{r.name}</code>
                  </td>
                  <td className="py-2 pr-3">
                    <code className="block max-w-[22rem] break-all">{r.value}</code>
                    <Button
                      variant="link"
                      size="sm"
                      className="px-0"
                      onClick={() => copy(r.value, key)}
                    >
                      {copied === key ? 'Copied' : 'Copy value'}
                      <span className="sr-only"> for the {r.purpose} record</span>
                    </Button>
                  </td>
                  <td className="py-2">
                    {r.ok === null ? 'Not checked' : r.ok ? 'Found' : 'Missing or wrong'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p aria-live="polite" className="sr-only">
        {copied ? 'Copied to the clipboard' : ''}
      </p>
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await client.mail.verifyDomain();
            })
          }
        >
          {busy ? 'Checking…' : 'Verify'}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            if (!window.confirm(`Remove ${domain.domain}? Sending from Insyght stops.`)) return;
            void run(async () => {
              await client.mail.removeDomain();
            });
          }}
        >
          Remove domain
        </Button>
      </div>
    </section>
  );
}

import Link from 'next/link';
import type { MailDomain, MailSender } from '@jobocate/api-sdk';

import { RecruiterShell } from '../../../../components/RecruiterShell';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { MailDomainSetup } from './mail-domain-setup';
import { MailSenderForm } from './mail-sender-form';

export const dynamic = 'force-dynamic';

/**
 * IATS-273: the agency's own mail domain. Insyght sends submittals from reply.<domain>, signs
 * them with the agency's DKIM key and receives the client's replies there. No third-party mailbox
 * is needed.
 */
export default async function MailDomainPage() {
  const cfg = await readRecruiterConfig();
  const base = cfg.applicationServiceUrl?.replace(/\/$/, '') ?? null;
  let domain: MailDomain | null = null;
  let sender: MailSender | null = null;
  let reachable = base !== null;

  if (base) {
    try {
      const [d, s] = await Promise.all([
        fetch(`${base}/api/v1/mail/domain`, { headers: cfg.headers, cache: 'no-store' }),
        fetch(`${base}/api/v1/mail/sender`, { headers: cfg.headers, cache: 'no-store' }),
      ]);
      if (d.ok) domain = (await d.json()) as MailDomain;
      else if (d.status !== 404) reachable = false;
      if (s.ok) sender = (await s.json()) as MailSender;
    } catch {
      reachable = false;
    }
  }

  return (
    <RecruiterShell
      title="Your agency mail domain"
      subtitle="Submittals go out from your own domain and client replies come back into Insyght."
    >
      <div className="flex max-w-3xl flex-col gap-4">
        <Link href="/recruiter/settings" className="text-sm text-muted-foreground hover:underline">
          ← Settings
        </Link>
        {!reachable ? (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
            The mail service could not be reached. Try again in a minute.
          </p>
        ) : (
          <>
            <MailDomainSetup
              apiBase={cfg.browser.application}
              tenantId={cfg.tenantId}
              domain={domain}
            />
            {domain ? (
              <MailSenderForm
                apiBase={cfg.browser.application}
                tenantId={cfg.tenantId}
                sender={sender}
                domain={domain.domain}
                replySubdomain={domain.replySubdomain}
              />
            ) : null}
          </>
        )}
        <section className="rounded-xl bg-card p-5 text-sm text-muted-foreground shadow-card">
          <h2 className="text-base font-semibold text-foreground">How it works</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Mail goes out from your address on <code>reply.</code> your domain, signed with a key
              only Insyght holds. Your main mailbox stays where it is.
            </li>
            <li>
              Each submittal has its own reply address, so a client&apos;s answer is matched to the
              right person exactly.
            </li>
            <li>
              Insyght suggests what a reply means. A person confirms every decision, and every
              message is sent only after you approve it.
            </li>
            <li>Message text is deleted after 90 days. The decision and its dates are kept.</li>
          </ul>
        </section>
      </div>
    </RecruiterShell>
  );
}

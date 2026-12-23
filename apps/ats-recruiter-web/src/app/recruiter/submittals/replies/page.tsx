import Link from 'next/link';
import type { InboundMail, SubmittalRecord } from '@jobocate/api-sdk';

import { RecruiterShell } from '../../../../components/RecruiterShell';
import { RepliesBoard, type SubmittalOption } from '../../../../components/submittals/RepliesBoard';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { loadSubmittalNames, recruiterClient } from '../../../../lib/submittals/names';

export const dynamic = 'force-dynamic';

const OPEN = ['CLIENT_REVIEWING', 'INTERVIEW', 'OFFER'];

/**
 * IATS-273: replies to submittals sent from Insyght, mail forwarded to decisions@ and logged calls,
 * for a person to confirm. Nothing here is decided without a person.
 */
export default async function RepliesPage() {
  const cfg = await readRecruiterConfig();
  let inbound: InboundMail[] | null = null;
  let options: SubmittalOption[] = [];
  if (cfg.applicationServiceUrl) {
    const apps = recruiterClient(cfg, cfg.applicationServiceUrl);
    try {
      const [mail, rows] = await Promise.all([
        apps.mail.inbound(true),
        apps.submittals.list({ limit: 200 }).catch((): SubmittalRecord[] => []),
      ]);
      inbound = mail;
      const open = rows.filter((r) => OPEN.includes(r.status));
      const names = await loadSubmittalNames(cfg, open);
      options = open.map((r) => ({
        id: r.id,
        label: [
          names.candidates.get(r.candidateProfileId) ?? 'Candidate',
          names.jobs.get(r.jobId) ?? 'job',
          r.clientId ? names.clients.get(r.clientId) : null,
        ]
          .filter(Boolean)
          .join(' · '),
      }));
    } catch {
      inbound = null;
    }
  }
  return (
    <RecruiterShell
      title="Client replies"
      subtitle="Replies to submittals sent from Insyght, forwarded mail and logged calls. Insyght suggests what each one means; you confirm."
    >
      <div className="flex max-w-4xl flex-col gap-4">
        <Link
          href="/recruiter/submittals"
          className="text-sm text-muted-foreground hover:underline"
        >
          ← Submittals
        </Link>
        {inbound === null ? (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
            The replies could not be loaded. Try again in a minute.
          </p>
        ) : (
          <RepliesBoard
            api={{ apiBase: cfg.browser.application, tenantId: cfg.tenantId }}
            inbound={inbound}
            submittals={options}
          />
        )}
      </div>
    </RecruiterShell>
  );
}

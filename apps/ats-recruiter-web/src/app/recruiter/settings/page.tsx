import Link from 'next/link';

import { RecruiterShell } from '../../../components/RecruiterShell';
import { SettingsBoard } from '../../../components/agents/SettingsBoard';
import { localDay } from '../../../lib/interviews/interviews';
import { MARGIN_FLOOR } from '../../../lib/placements/placements';
import {
  FIRM_SENDING_MAX,
  representativeColleagues,
  representativeConnections,
  representativeEnabled,
  representativeMailboxes,
  representativePolicy,
} from '../../../lib/agents/representative';

export const dynamic = 'force-dynamic';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

export default function SettingsPage() {
  // No connections or firm settings API exists yet (IATS-170 is screens first), so everything here
  // is labelled representative data and Save stores nothing.
  const now = new Date();
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

  return (
    <RecruiterShell
      title="Settings and connections"
      subtitle="Where agents can work on your behalf, and what still needs your approval."
    >
      <Link
        href="/recruiter/settings/m365"
        className="mb-4 block rounded-xl bg-card p-4 text-sm shadow-card hover:bg-muted"
      >
        <span className="font-semibold">Microsoft 365 mailbox</span>
        <span className="block text-muted-foreground">
          Connect your own Outlook to send approved candidate emails and read free and busy times.
        </span>
      </Link>
      <Link
        href="/recruiter/settings/mail-domain"
        className="mb-4 block rounded-xl bg-card p-4 text-sm shadow-card hover:bg-muted"
      >
        <span className="font-semibold">Your agency mail domain</span>
        <span className="block text-muted-foreground">
          Send submittals from Insyght on your own domain, and have client replies land in Insyght.
        </span>
      </Link>
      <Link
        href="/recruiter/settings/erasure-review"
        className="mb-4 block rounded-xl bg-card p-4 text-sm shadow-card hover:bg-muted"
      >
        <span className="font-semibold">Mail to check after an erasure</span>
        <span className="block text-muted-foreground">
          Administrators: messages that may still name someone who asked to be erased.
        </span>
      </Link>
      <SettingsBoard
        connections={representativeConnections(ago)}
        policy={representativePolicy()}
        enabled={representativeEnabled()}
        mailboxes={representativeMailboxes()}
        colleagues={representativeColleagues()}
        firmSendingMax={FIRM_SENDING_MAX}
        marginFloor={MARGIN_FLOOR}
        now={now.toISOString()}
        today={localDay(now, FIRM_TIME_ZONE)}
        timeZone={FIRM_TIME_ZONE}
        representative
      />
    </RecruiterShell>
  );
}

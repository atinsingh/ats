import { RecruiterShell } from '../../../components/RecruiterShell';
import { SubmittalsBoard } from '../../../components/submittals/SubmittalsBoard';
import { draftNotes } from '../../../lib/ai-recruiter/live';
import { loadContacts, loadNameDisplay } from '../../../lib/clients/contacts-live';
import { loadSubmittals } from '../../../lib/live/loaders';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import { representativeSubmittals } from '../../../lib/submittals/representative';
import { ShortlistLinks } from '../../../components/shortlists/ShortlistLinks';
import { loadSubmittalNames, recruiterClient } from '../../../lib/submittals/names';
import {
  shortlistGroups,
  type LinkSummary,
  type ShortlistGroup,
} from '../../../lib/shortlists/shortlists';

export const dynamic = 'force-dynamic';

export default async function SubmittalsPage() {
  // Real submittals whenever application-service answers, with names looked up from the
  // candidate and job services. Otherwise the page falls back to labelled representative data.
  const cfg = await readRecruiterConfig();
  const now = new Date();
  const live = await loadSubmittals(cfg);
  // IATS-239: people with a client, ready to share as one shortlist link, and the links already sent.
  let groups: ShortlistGroup[] = [];
  let links: LinkSummary[] = [];
  if (cfg.applicationServiceUrl && live) {
    try {
      const rows = await recruiterClient(cfg, cfg.applicationServiceUrl).submittals.list({
        limit: 200,
      });
      groups = shortlistGroups(rows, await loadSubmittalNames(cfg, rows));
      const [contacts] = await Promise.all([
        loadContacts(
          cfg,
          groups.map((g) => g.clientId),
        ),
        draftNotes(cfg, groups),
      ]);
      const display = await loadNameDisplay(
        cfg,
        groups.map((g) => g.clientId),
      );
      for (const g of groups) {
        g.contacts = contacts.get(g.clientId);
        g.nameDisplay = display.get(g.clientId);
      }
      links = await recruiterClient(cfg, cfg.applicationServiceUrl)
        .shortlists.list()
        .catch(() => []);
    } catch {
      groups = [];
    }
  }
  return (
    <RecruiterShell
      title="Submittals"
      subtitle="Everyone you have put forward, by client and status. A client silent for more than 3 business days is flagged for a follow-up."
    >
      <SubmittalsBoard
        submittals={live ?? representativeSubmittals(now)}
        now={now.toISOString()}
        representative={live === null}
        api={live ? { apiBase: cfg.browser.application, tenantId: cfg.tenantId } : null}
      />
      <ShortlistLinks
        baseUrl={cfg.browser.application}
        tenantId={cfg.tenantId}
        portalUrl={cfg.jobPortalUrl}
        firmName={cfg.firmName}
        today={now.toISOString()}
        ai={cfg.aiDrafts}
        groups={groups}
        links={links}
      />
    </RecruiterShell>
  );
}

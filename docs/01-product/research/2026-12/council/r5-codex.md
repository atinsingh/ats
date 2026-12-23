## Verdict
DISAGREE

## Will it work score
6/10, because standalone sending is credible, but v5 can pass while recruiters bypass it, corporate filters quarantine CVs, or the queue recommends chasing clients who already answered.

## Blocking objections
1. **Gate 1 can pass with only two desks that both benefit and agree to switch.** Two groups of five among eight can overlap that little. One [Firefish reviewer](https://www.capterra.com/p/226344/Firefish/reviews/) valued Outlook logging and found the CV sending workflow awkward. That’s anecdotal evidence of friction. Require the same five desks to show a replay win and book a dated standalone start. Keep Gate 0’s no-fallback week. In Gate 2, disable connectors for the primary test and require at least 8 of 10 agencies to send ≥90% of eligible submittals through Insyght during their first 30 active days. Audit against independent desk records and include bypasses in the outcome analysis.

2. **Gate 0 can hide corporate delivery failures.** [DMARC](https://learn.microsoft.com/en-us/defender-office-365/email-authentication-dmarc-configure) checks From alignment through SPF or DKIM. [Mimecast](https://mimecastsupport.zendesk.com/hc/en-us/articles/34000716013203-Impersonation-Protect-Impersonation-Protection-Definitions) can separately flag Reply-To mismatches. Compare normal agency mail, agency-subdomain replies and Insyght-domain replies using equivalent dummy CV attachments at consenting corporate Microsoft 365 and Google Workspace tenants, including filtered gateways. Require ≥95% confirmed inbox placement per provider for each configuration offered, across at least 20 preselected corporate deliveries per provider and configuration. Report seeds separately. Count unknowns as unconfirmed and extend the test if volume falls short.

3. **Reconciliation can credit decisions recovered after a bad chase.** [JazzHR](https://postmarkapp.com/podcast/demystifying-inbound-email-processing-with-jazzhr) uses unique reply addresses and a separate address for outside correspondence. A token identifies the thread. [Recruit CRM](https://help.recruitcrm.io/en/articles/1801407-submit-candidates-to-contacts) supports up to 20 candidates in one email. Add a per-submittal forwarding address and one-click off-thread logging. Require recruiter confirmation for ambiguous shortlists and an outside-reply check before chasing or pausing. In Gates 0 and 2, freeze the queue before each audit. Require ≥95% correct capture by the next daily queue, zero wrong matches and zero chases sent after a decision. Score audit-only discoveries as misses. Test fresh emails, forwarded replies and calls explicitly.

## Non-blocking improvements
- Replay Gate 1 using only information standalone Insyght would have received. Keep the full mailbox as the answer key.
- To test ATS drift, report how many renewals come from agencies keeping their existing ATS and using the decision queue weekly. Count CV preparation, duplicate entry and off-thread checks against time saved.

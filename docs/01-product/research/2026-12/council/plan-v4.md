# Insyght positioning and first bet: plan v4 (council round 4)

v4 keeps v3's bet: email-native client follow-through beside any ATS. Grok and Codex both rejected the full-desk alternative. This version fixes round 3 (Grok 5/10, Codex 6/10, Claude 8/10).

## 1. The claim, narrowed to what the evidence supports
Other tools already cover parts of this job:
- **PlacementFlow** reads emailed client feedback and records a decision. It is Outlook-only and has no ATS sync.
- **Verselo** drafts chasers in Gmail next to an ATS.
- **Carly** sends multi-ATS submittal updates and lists of outstanding feedback.
- **SourceWhale** stops nudging once a client replies.
- **Streak** classifies Gmail with custom prompts.
- **Gem** classifies candidate interest.
- **Recruit CRM and Candidately** capture decisions through links.

**What no documented product does:** match ordinary client replies to the right candidate–vacancy decision on both Gmail and Outlook, beside any ATS, with advice on which searches to pause and a sent-mail evidence record. That narrow gap is the bet. It counts only if the gate-1 replay proves it.

## 2. The bet (from v3; changes marked)
For 2–5-recruiter perm boutiques on **Microsoft 365** (the first segment), Insyght reads the mailbox and runs one daily queue: who to call today, and which searches to pause.

- **Outlook first. Gmail only after Google verification clears.**
- Each reply is matched by thread, job and candidate. Ambiguous replies go to the recruiter. Chasers are held back on any unresolved record. Phone decisions are logged with one click.
- **New: optional write-back** by CSV or webhook, plus one-click export to a set of common ATSs. Gate 1 measures the time spent rekeying, and that time counts against the minutes saved.
- Chasers and candidate updates are drafted, then sent by the recruiter after approval, from their own mailbox.
- **Evidence pack:** sent-mail facts only, meaning what went out, when, to whom and which CV version. **Consent and terms show as unknown unless separately evidenced.** There is no shared ledger.
- **Agencies with no ATS can use Insyght's full desk at the same price.** That is our answer to ATSpro selling a whole desk at £49 a seat.

## 3. Privacy and security
- **Microsoft:** publisher verification and two successful customer-tenant admin grants by 2027-01-15. The pilot invite carries the admin-consent link.
- **Google:** submit restricted-scope verification now and budget for the annual CASA assessment (about US$499 for Tier 2, or about US$3,499 for Tier 3). Expect about 6 weeks, so no Gmail desks in the pilot until it clears.
- Minimal scopes. Only matched submittal threads are processed and stored, with 90-day retention, tenant scoping and an audit trail.
- A DPA with each agency, with Insyght as processor.
- Mailbox content is used only to run that desk's queue. It never trains a shared model.

## 4. Channel and owner
- **Founder (Atin):** sources 30 qualified Microsoft 365 boutique owners by 2027-01-29, through LinkedIn and referrals from small-agency consultancies. Reddit is used for conversations, not as a pilot source.
- Interview 8 of them and offer the pilot to all 30.
- **Launch requires 10 dated, paid bookings with admin consent.** If fewer, delay or stop.

## 5. Gates
0. **Feasibility, by 2027-01-15.** Run two consenting Outlook desks for one consecutive week and reconcile against independent desk records (ATS, linked CVs, fresh threads, phone notes). Pass needs all three:
   - ≥95% of submittals captured;
   - ≥95% of decisions captured correctly;
   - zero wrong matches.
1. **Interviews, by 2027-01-29.** Replay each desk's last three submittal threads against its current tools and against Carly/PlacementFlow where available. Pass: at least 5 of 8 desks recover a missed decision, or avoid a chase that the alternatives miss.
2. **Pilot, February–April 2027.** Paid at full price, with no credit.
   - Freeze eligible searches before assignment. Randomise whole agencies to an immediate or delayed rollout (stepped wedge).
   - Audit calls and email the same way in both arms. Follow each final submittal for 5 business days.
   - Estimate power from historical volumes and clustering.
   - Primary metric: share of unique candidate–vacancy submittals that reach Interview or Pass within 5 business days.
   - Pass: a ≥10-point lift with a confidence interval excluding zero, and no fall in interviews per assigned search. Chasing minutes saved, net of review and rekeying time, are reported.
   - If underpowered, the result is directional and there is no expansion.
3. **Price and break-even.**
   - **£29 per recruiter per month, minimum 2 seats (£58 to £145 a month).** That positions it below a full desk. The full desk is included for agencies with no ATS.
   - Before building, write the annual fixed costs (verification and CASA, support, onboarding, model use, hosting) and the agency count that breaks even. Stop or cut scope if that count is above the reachable pipeline.
   - Pass: ≥4 of 10 renew at full price.

## 6. Unchanged
- The pain is commercial and comes after the submittal. Lead with the outcome, not "hiring OS" or AI screening.
- The OS stays as the tenant-isolated architecture.
- AI drafts; the recruiter approves.
- Perm placements first; payroll stays out.
- Portable export.

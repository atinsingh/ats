# Insyght positioning and first bet — plan v3 (council round 3)

Changes from v2 follow the round-2 critiques: Grok 4/10, Codex 5/10, Claude 7/10. The founder confirmed that Bullhorn has no special importance to Insyght.

## 1. Dropped in v3
- **Bullhorn overlay first.** Candidately, 3DIQ and SourceWhale already sell that follow-through job on the Bullhorn Marketplace. Bullhorn's dashboard, Automation and Amplify already flag stalled sendouts. API access needs a paid contract and Bullhorn's approval, Bullhorn can reprice or copy the product, and £49 per agency can't cover the access fees.
- **BCC or forward capture.** It misses replies.
- **Unpaid pilot**, and **within-agency randomisation**, which leaks between arms.

## 2. The bet: email-native client follow-through that works with any ATS, or none
**For 2–5-recruiter permanent-placement boutiques whose client decisions live in Gmail or Outlook threads, Insyght reads the mailbox and runs one daily queue: "who to call today, which searches to pause."**

- **Mailbox-native, not tied to an ATS platform.** The recruiter connects Gmail or Outlook with OAuth. Insyght finds submittal threads (outbound CVs sent to client contacts) and the client's replies in those threads. It classifies each reply as Interview, Pass with a reason, Question or Other, matched by thread, job and candidate. Ambiguous replies (for example several CVs in one thread) go to the recruiter to confirm, and chasers are held back until they do. Phone decisions are logged in one click.
- **Works next to any ATS**, including cheap ones (Manatal, Recruit CRM, Zoho) and spreadsheets. There is an optional CSV or webhook export and no required integration, so no platform can lock us out or charge us for access. Agencies without an ATS can use Insyght's existing desk, which is the same product with nothing more to buy.
- **Daily queue.** It shows:
  - each submittal with no decision by its reply-by date;
  - clients going quiet, measured against their own history;
  - "pause this search?", shown with the last client signal behind it (always the recruiter's action, never automatic);
  - for each item, a drafted chaser and a drafted candidate update, sent only on the recruiter's approval and from their own mailbox.
- **Evidence pack.** It is one-sided and exportable: timestamp, consent, CV version, the agency's terms, and the date of disclosure, all taken from the actual sent mail. There is no shared ledger until a dispute audit justifies one.
- **The no-login link stays optional hygiene.** No further work on it is planned.

**Where the gap is, from round-2 research.** Existing tools either live inside one ATS platform (Bullhorn apps, Bullhorn Automation) or nudge without reading the client's decision (SourceWhale Inbox Agent). None turns ordinary email replies into decisions across any ATS, adds search-pause advice, and produces evidence from sent mail. **[Verify in round 3]**

## 3. Privacy and security, required before the pilot
- Minimal OAuth scopes. Only threads with a client contact and a CV attachment, or a known submittal, are processed. Personal mail is never stored. Message bodies are kept only for matched threads, with a 90-day retention limit by default.
- Storage is tenant-scoped and access is audited. The agency signs a data processing agreement; we are the processor.
- Google restricted-scope verification and a CASA security assessment for Gmail, plus Microsoft publisher verification. These cost time and money and are part of gate 0.
- AI classifies and drafts. A human confirms decisions and approves every message.

## 4. Channel and owners
- **Owner:** the founder (Atin) runs interviews and the pilot; Claude Code builds.
- **Channel:** the founder's LinkedIn outreach to boutique owners; recruiter communities (r/RecruitmentAgencies, UK and Canadian independent recruiter groups); referrals from small-agency consultancies. Target: 30 qualified conversations, leading to 8 interviews and then 10 paying pilot agencies.

## 5. Gates (with dates)
0. **Feasibility, by 2027-01-15.**
   - Replay 100 known decisions from two consenting mailboxes. Pass: at least 95 captured and 0 matched to the wrong record.
   - Start Google and Microsoft app verification.
1. **Interviews, by 2027-01-29.** Replay each desk's last three submittal threads against its current tools. Pass:
   - at least 5 of 8 show a missed decision or an unnecessary call;
   - at least 4 of 8 commit to mailbox access with a dated start.
2. **Paid pilot, February–March 2027.** It costs £99 per agency per month, credited against the first year.
   - Randomise at recruiter or desk level, and audit both arms the same way against sent mail and replies.
   - Primary metric: the share of all unique candidate–vacancy submittals reaching Interview or Pass within 5 business days.
   - Run a power calculation from the gate-1 baseline first. If 10 agencies can't detect 10 points, extend the pilot or treat the result as directional.
   - Secondary metrics: chasing minutes, and interviews per search.
3. **Price, April 2027.** £49 per recruiter per month, with a minimum of 2 seats. That is in line with Candidately (from $49/user) and ATSpro (£49/user), and has no platform API cost. Pass: at least 4 of 10 renew. A break-even check against costs for acquisition, onboarding, support, model usage and verification has to show a reachable customer count.

If gate 0 or gate 1 fails, we stop and rethink.

## 6. What stays true
- The agency's pain is commercial and comes after submittal. Lead with the outcome, not "hiring OS" or AI screening.
- "Hiring OS" stays the architecture: tenant-isolated, branded desks.
- AI drafts and the recruiter approves.
- Permanent placements come first; contract payroll stays out.
- Portable export from day one.

## 7. Question for the council
Is email-native follow-through, which works with any ATS, a bet you would fund? Or should the bet be the full desk for small boutiques on cheap tools instead? Argue for the switch if you believe the full desk is better.

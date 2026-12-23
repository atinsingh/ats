# Insyght plan v7 (final): standalone, connectors optional: standalone, connectors optional

Round 4 reached agreement on v4 (Claude 8, Codex 8, Grok 7). **The founder then set a hard constraint:**

> "I don't want my product to be dependent on any other product, it's a trap. We can develop connectors, but no dependency."

v4's core workflow needed a Microsoft 365 mailbox grant, which is a dependency. v5 keeps everything agreed in v4 and changes only where the data comes from.

## The change
- **The core works with no third-party product.** The recruiter sends submittals from Insyght. Mail goes out from the agency's own domain, verified in Insyght (SPF, DKIM and DMARC through our own sending infrastructure or a swappable mail provider behind an internal interface). Every submittal email has a per-thread **reply-to address owned by Insyght** (e.g. `s-<token>@reply.<agency-domain>`), so replies land in Insyght. The agency still gets copies in its own mailbox.
- Insyght classifies each reply as Interview, Pass with a reason, Question or Other, and matches it to the candidate and vacancy using the thread token. That match is exact, not inferred. Ambiguous replies go to the recruiter, and nothing is chased while one is unresolved. Phone decisions are logged in one click.
- The daily queue, pause advice, approved chasers, candidate updates and the sent-mail evidence pack are as in v4. The full desk is Insyght's own: jobs, candidates, pipeline and clients already exist.
- **Optional connectors, never required:**
  - Outlook and Gmail, for desks that insist on sending from their own client.
  - ATS import and export, plus write-back (CSV, webhook, or specific ATS APIs where allowed).
  - The no-login client link.

  Each connector can be switched off with no loss of core function.
- **Swappable providers behind our interfaces:** email sending and receiving, and the AI models. That is already the pattern for the AI worker (LiteLLM and Ollama).

## What v5 removes from the critical path
Google CASA and Microsoft verification become connector work. Admin-consent grants are no longer a launch condition.

## New risks (each needs a gate)
1. **Behaviour change.** Recruiters must send submittals from Insyght instead of Outlook or Gmail.
2. **Deliverability.** Client mail must reach the inbox, not spam, on the agency's domain. Corporate filters may treat an unfamiliar reply-to address with suspicion.
3. **Replies outside the thread.** A client may answer by phone, in a new email to the recruiter's personal address, or by forwarding to a colleague. Without a mailbox connector, those replies are not seen.
4. **Positioning.** This is now a desk the agency sends from, which brings us closer to "another ATS". The wedge must remain decision follow-through, not record-keeping.

## Revised gates
0. **Feasibility, by 2027-01-15.** Two consenting desks send one consecutive week of real submittals from Insyght. Pass:
   - Inbox placement of at least 95% on the major providers, using seed tests plus client confirmation.
   - At least 95% of decisions captured correctly, reconciled against desk records including phone notes and off-thread replies.
   - Zero wrong matches.
   - Recruiters must keep sending from Insyght through the whole week, with no fallback to Outlook.
1. **Interviews, by 2027-01-29.** As in v4, plus one test: would the desk send its submittals from Insyght? Pass: at least 5 of 8 show a missed decision or a chase the current tools miss, and at least 5 of 8 say yes to sending from Insyght with a dated start.
2. **Pilot.** As in v4: paid, stepped wedge, frozen searches, a lift of at least 10 points with a confidence interval excluding zero, and no fall in interviews per search. Launch needs 10 paid bookings. Admin consent is no longer required.
3. **Price.** £29 per recruiter, minimum 2 seats, with the full desk included and no claim to beat every desk (Manatal is $15–19). Break-even is written before the build, with fixed and per-agency costs kept separate. Renewal counts only once the next invoice is paid after 30 active days.

## Carried over from round-4 non-blocking points
- Gate 1 is head-to-head against Carly and PlacementFlow, with no "where available" exceptions. Wins against current tools and head-to-head wins are reported separately.


## v6 fixes (from round 5: Grok 5/10, Codex 6/10, Claude 7/10)
1. **The From and Reply-To addresses both sit on the agency's subdomain.** Mail is sent From `recruiter@reply.<agency-domain>`, with a per-thread Reply-To on the same subdomain, and the subdomain's MX points to Insyght. A reply to either address reaches Insyght. The agency's root MX stays on its own provider. `@reply.insyght.app` is **not offered** on the core path. DKIM is aligned to the agency domain, and SPF and DMARC are aligned.
2. **Mail that leaves the thread.** Each desk gets a forwarding address, `decisions@reply.<agency-domain>`, for stray replies, and the queue has one-click logging for phone and off-thread decisions. Before any chase or pause suggestion, Insyght checks for outside replies on that submittal: forwarded mail, logged calls and new mail from the client contact. Items are labelled "no recorded decision", never "client silent". Shortlists with several candidates need the recruiter to confirm ambiguous replies.
3. **Capture metric.** A decision counts as captured only if it was recorded before the next daily queue. Pass needs ≥95% correct capture by the next queue, zero wrong matches and **zero chases sent after a decision**. Decisions found only in the audit count as misses. Fresh emails, forwarded replies and calls are tested explicitly. The queue is frozen before each audit.
4. **Corporate deliverability.** Gate 0 tests normal agency mail against Insyght-sent mail on the agency subdomain. It uses dummy CV attachments and consenting corporate tenants: Microsoft 365 with Defender, Google Workspace, and at least one Mimecast or Proofpoint gateway, with ≥20 preselected deliveries per provider. Pass needs ≥95% confirmed inbox placement per provider. Seed results are reported separately, and unknown placements count as unconfirmed.
5. **Adoption gates.**
   - **Gate 1:** the *same* ≥5 of 8 desks must both show a replay win and book a dated standalone start. The replay uses only the information standalone Insyght would have received, with the full mailbox as the answer key.
   - **Gate 2:** connectors are disabled for the primary test. ≥8 of 10 agencies must send ≥90% of eligible submittals through Insyght during their first 30 active days, audited against independent desk records. Bypasses are included in the outcome analysis.
   - **Tracking:** time-to-send compared with Outlook. To watch for drift toward "another ATS", track renewals from agencies that keep their existing ATS and use the queue weekly.

## v7 fixes (from round 6: Codex AGREE 7/10, Grok 7/10 with one blocker)
1. **Mailbox copies are notifications only.** The copy in the agency's own mailbox exists so the recruiter knows a reply arrived. Every recruiter reply on a live submittal thread is sent from Insyght. The copy is no-reply (Reply-To removed) and carries a "reply in Insyght" link, so Outlook can't start a side thread.
2. **Capture is audited throughout gate 2, not only in gate 0.** The gate-0 capture rules apply for each agency's first 30 active days:
   - the queue is frozen on a fixed schedule, twice a week (Tuesday and Friday), for the agency's first 30 active days;
   - at least 95% of decisions are captured correctly by the next queue;
   - zero wrong matches, and zero chases sent after a decision;
   - audit-only discoveries count as misses;
   - misses are reported by channel (email, forwarded, phone, fresh mail).
3. **Deliverability.** `reply.<agency-domain>` is warmed before gate 0, because Mimecast's newly-observed-domain check would otherwise flag it. A test gateway with the From/Reply-To mismatch check confirmed switched on is part of gate 0. Insyght's 95% placement is scored separately from the agency's normal mail.
4. **Adoption guard in gate 2.** Time-to-send compared with Outlook, including CV preparation and duplicate entry.
5. **Buyer evidence.** Each renewing buyer is asked which decision Insyght caught, or which unnecessary chase it prevented. We report how many can name one. In gate 1 we log whether the buyer heard "another ATS".

## Status
**Agreed by the council on 2026-12-23**: Claude AGREE 8/10, Grok AGREE 8/10, Codex AGREE 7/10, with no blocking objections. Grok's two round-7 refinements are included: the no-reply mailbox copy and the fixed audit schedule.

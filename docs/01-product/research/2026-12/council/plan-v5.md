# Insyght plan v5 (council round 5): standalone, connectors optional

Round 4 reached agreement on v4 (Claude 8, Codex 8, Grok 7). **The founder then set a hard constraint:**

> "I don't want my product to be dependent on any other product, it's a trap. We can develop connectors, but no dependency."

v4's core workflow needed a Microsoft 365 mailbox grant, which is a dependency. v5 keeps everything agreed in v4 and changes only where the data comes from.

## The change
- **The core works with no third-party product.** The recruiter sends submittals from Insyght. Mail goes out from the agency's own domain, verified in Insyght (SPF, DKIM and DMARC through our own sending infrastructure or a swappable mail provider behind an internal interface). Every submittal email has a per-thread **reply-to address owned by Insyght** (e.g. `s-<token>@reply.<agency-domain>` or `@reply.insyght.app`), so replies land in Insyght. The agency still gets copies in its own mailbox.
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

## Question for the council
Does v5 still work under the founder's no-dependency constraint? If off-thread replies make the queue unreliable without a mailbox connector, say how to close that gap without making a connector mandatory.

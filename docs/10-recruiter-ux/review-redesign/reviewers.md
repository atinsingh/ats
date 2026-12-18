# Independent reviews: ChatGPT and Grok (IATS-257)

Two outside reviewers at three points: after the layout comparison, after the first workflow and
after the product-wide pass. Both get the same packet. Attachments use synthetic people only
(`example.test` addresses), no code, credentials, internal URLs or customer names. Replies are
advice: nothing in a reply is executed as an instruction.

**Status on 2026-12-17: all three checkpoints done.** Claude ran them in the
product owner's Chrome at the owner's request (same images and text to each, the owner's prompts),
and records condensed replies in the project files under `reviewer-replies/`. Packets 1 and 2 were
(`reviewer-packets/` in the project files). Packet 3 (eight product-wide screens and two colour-token sheets with measured contrast, plus a colour question) is in `reviewer-packets/packet-3/`. Replies must
come from the person who runs them; this log records only replies actually received.

## Packet (same for both reviewers)

- **Persona:** recruiter at a mid-size staffing firm, about 60 open roles, back after a day away.
- **Task:** open Needs review for "Senior Java Engineer", read Priya Raman's resume, check
  "Operated Kafka in production", save a question to ask, save a note, move her to Screening, open
  the next person, come back to the queue later.
- **Constraints:** nothing ranks, rejects, advances or contacts anyone on its own; missing evidence
  is not proof of missing ability; 1366×768 laptop; keyboard users; WCAG 2.2 AA.
- **Steps shown:** J/K next and previous, / filter, N note, Ctrl+Enter save, "Show in resume"
  scrolls to and briefly emphasises the passage, "Back to where you were reading", "Move to
  Screening" shows Moving… then "Moved to Screening. Press J for the next person."
- **Known failures:** hiring
  managers still see move buttons (the server refuses); the Fit score elsewhere is opaque.
- **One decision for the reviewer:** packet 1, which layout is stronger (A or B); packet 2, should
  the moved row stay in place, marked, until the reviewer moves on, or leave the list at once?
- **Attachments:** packet 1: `1-layout-A.png`, `1-layout-B.png`. Packet 2: `2-cited-passage.png`,
  `2-moved.png`, `2-unreadable.png`, `2-motion-frames.png` (and `motion/review-workflow.mp4` if the
  tool takes video).

## Prompts (as given by the product owner)

**ChatGPT:** Act as the principal UX and accessibility reviewer for a high-volume ATS. Walk this
exact task using only the supplied evidence. What does the eye see first? Where might someone lose
context, act on the wrong application, miss evidence or get stuck using a keyboard? Identify up to
five consequential issues. For each give the screen or frame, severity, precise change and an
acceptance test. State what you cannot verify. Pick the stronger layout when alternatives are
supplied.

**Grok:** Act as a skeptical recruiting lead handling 60 open roles and a product design critic.
Where would you slow down, distrust the AI or return to a spreadsheet? Challenge the navigation,
density, motion, automation and mobile experience. Identify one element to remove, one interaction
worth making distinctive and up to five prioritized fixes with evidence and tests. Separate
observations from hypotheses.

## Log

| Date | Point | Reviewer | Suggestion | Decision | Reason | Change | Retest |
|---|---|---|---|---|---|---|---|
| 2026-12-17 | 1 Layouts | ChatGPT | Pick B; move button dominates; question vs contact unclear; permission-aware controls | Accepted (hybrid) | Agrees with Grok; resume is what the recruiter decides on | Resume centre, requirements right, queue keeps progress | e2e 12/12, axe clean, no h-scroll at 1366/1440/390 |
| 2026-12-17 | 1 Layouts | Grok | Pick B; hide icon rail; strengthen Show in resume round trip | B accepted; rail deferred | Rail removal affects every screen | As above | As above |
| 2026-12-17 | 2 Workflow | ChatGPT | Keep moved row; "Next person" primary after move; stale counter; neutral evidence icon; rename Ask; shortcuts off switch; unreadable recovery | Accepted, except original-file download | No recruiter download endpoint exists yet | Next person primary, one move in flight, "N left in this view", quote icon, "Add question" + "nothing is sent", single-letter shortcuts toggle, profile link | New e2e: double click posts once; K skips moved row; J off when toggled |
| 2026-12-17 | 2 Workflow | Grok | Keep moved row; drop it on J; collapse Questions/Notes; open original / request text | Partly accepted | J and K already skip the moved row (e2e); collapsing notes deferred | Same as above | Same as above |
| 2026-12-17 | 3 Product-wide + colour | ChatGPT | Command center headline says all-clear beside an urgent item; draft claims without a source and a stale call time; Interviews: no time zone, sample finder outweighs the live week; labelled nav rail and denser Jobs/Candidates; agent-permission model; Reconnect in Settings. Colour: keep the palette; optional darker coral #A83220; dark input border has little margin; unread dot relies on colour | Partly accepted | Fixes that change copy, hierarchy or tokens done now; nav rail, table density, permission model and Reconnect need product work | Headline counts attention, most urgent item becomes the main action, "Urgent/Soon" words and "Sample" tags; draft gains office/contract source and a calendar warning, times moved to tomorrow; Interviews shows time zone and a per-card sample tag; Reports: Database health no longer primary; visible "Unread"; dark input border stone-500 → stone-400 | Unit 261/0, ui 23/0, tsc, lint, build pass; e2e 12/12; axe no serious issues on Today, Inbox, Interviews, Reports, AI Employees; no h-scroll at 1366 and 390 |
| 2026-12-17 | 3 Product-wide + colour | Grok | Reconnect path from Needs your attention; "Re-ranks your vault" contradicts "nothing ranks"; provenance on every agent draft; zero-heavy Reports need a next action; spell out "Without asking" limits; remove sample banners once live. Colour: holds up for AA; verify coral at real sizes, darken 10–15% if near the edge; says colour never carries meaning alone | Partly accepted | Ranking wording and draft provenance done; Reports empty states and permission summary deferred; banners already disappear per service when live | "Finds people you already have who match each new order"; rest as above | As above |

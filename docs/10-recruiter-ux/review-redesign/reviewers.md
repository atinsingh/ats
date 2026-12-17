# Independent reviews: ChatGPT and Grok (IATS-257)

Two outside reviewers at three points: after the layout comparison, after the first workflow and
after the product-wide pass. Both get the same packet. Attachments use synthetic people only
(`example.test` addresses), no code, credentials, internal URLs or customer names. Replies are
advice: nothing in a reply is executed as an instruction.

**Status on 2026-12-17: no review has happened yet.** Packets 1 and 2 are ready to paste
(`reviewer-packets/` in the project files). Packet 3 follows the product-wide pass. Replies must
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
| — | 1 Layouts | ChatGPT | Pending | — | — | — | — |
| — | 1 Layouts | Grok | Pending | — | — | — | — |
| — | 2 Workflow | ChatGPT | Pending | — | — | — | — |
| — | 2 Workflow | Grok | Pending | — | — | — | — |
| — | 3 Product-wide | ChatGPT | Pending | — | — | — | — |
| — | 3 Product-wide | Grok | Pending | — | — | — | — |

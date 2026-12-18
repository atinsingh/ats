# Layout decision: queue + reading pane (IATS-257)

Both layouts were built on the same components and data and run through the same task in Chromium
on 2026-12-17. Screens: `layouts/A-queue-and-reading-pane-1366.png` and
`layouts/B-immersive-resume-1366.png` in the project files.

- **A. Persistent queue + reading pane.** Queue (376px, resizable 280–560) · requirements and notes
  (300–380px) · resume.
- **B. Immersive document + compact queue.** Compact queue (260px) · resume (wide) · requirements.

## Measured

| | A 1366×768 | B 1366×768 | A 1440×900 | B 1440×900 |
|---|---|---|---|---|
| Queue width | 359px | 259px | 359px | 259px |
| Resume pane width | 556px | 676px | 630px | 750px |
| Requirement decision groups on screen after citing | 1 | 1 | 2 | 2 |
| Task completed with the keyboard path (N, Ctrl+Enter, J) | Yes | Yes | — | — |
| Queue shows waiting time and requirement progress | Yes | No (no room) | Yes | No |
| View tabs fit without overlap | Yes | No (tabs ran under the menu) | Yes | No |

Long resumes: both cap the reading measure at 72 characters, so B's extra width became margin, not
more readable text.

## Decision

A wins. The task is high-volume triage across a queue: waiting time and progress per row decide who
to open next, and B had no room for them. B's wider resume added blank space because of the
reading-measure cap. B's code path was removed; one design system remains.

Kept from B: the reading measure and the "Back to where you were reading" control.

Revisit if reviewers report that the resume feels cramped at 1366px; the queue is resizable and can
be narrowed to 280px.

## Revised after outside review (2026-12-17)

Both outside reviewers (ChatGPT and Grok, same packet, see `reviewers.md`) picked B. Their shared
reason: the resume is the thing the recruiter decides on, so it should be the main reading surface,
and putting the finder's requirements first risks anchoring the reader on the tool's reading.
ChatGPT also credited A for queue density and per-row progress, which B lacked.

The build now combines them: **queue (360px, with waiting time and progress) · resume (centre,
widest) · requirements, questions and notes (300–348px, right)**. Source order matches reading
order, so Tab goes resume, then requirements, then notes. Below 1024px the panels stack, with the
resume in a reading window of 65% of the screen height and the requirements after it.

| | Before (A) 1366×768 | Now 1366×768 |
|---|---|---|
| Queue width | 359px | 359px |
| Resume pane width | 556px | about 588px (screenshot) |
| Requirements column | 380px | 347px |
| View tabs fit | Yes | Yes |
| Horizontal scroll at 1366 / 1440 / 390 | None | None |

Screens: `after-review/hybrid-1366.png`, `hybrid-1440.png`, `hybrid-390.png` in the project files.
Not done: hiding the global icon rail during review (Grok's "remove" pick); recorded as a follow-up.

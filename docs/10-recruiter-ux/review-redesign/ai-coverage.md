# Where AI helps, and where it stops (IATS-257)

No language model runs in this build: the AI worker uses a stub gateway and the LiteLLM gateway
(PR #84) is off by default. The evidence finder in the review workspace is ordinary, deterministic
software and is labelled that way ("The evidence finder points to resume lines; it does not judge").
Rows marked **Planned** describe the intended help; they are not built.

## Decision boundaries (all modules)

- Nothing ranks, rejects, advances, hires, changes pay or contacts anyone on its own.
- No opaque suitability scores, personality guesses or sensitive proxies in new work. The existing
  Fit score is audited separately (`fit-score-audit.md`).
- The full queue is always shown; its order is a plain rule the reviewer picked and is explained on
  screen ("Oldest first, so nobody waits longest by accident").
- Generate, view, edit, approve and execute are separate permissions. Today: recruiters and admins
  decide and move; hiring managers view and note; AI drafts wait in Approvals.
- Resumes, emails and web pages are untrusted data. Lines addressed to software are excluded from
  evidence and the reviewer is told ("This resume contains text addressed to software…").
- Missing evidence is never treated as proof of missing ability ("That is not proof…").

## Coverage

| Module | Task | Friction today | Help | Inputs | Placement | Control | Failure path | Metric |
|---|---|---|---|---|---|---|---|---|
| Review | Check a requirement against a resume | Reading the whole resume for each requirement | **Built:** finder links each requirement to lines, flags learning-only and contradictory claims, suggests a question | Resume text, job requirements | Requirement list beside the resume | Person picks Verify / Ask / Not shown; question is editable or discardable | Unreadable upload says so and disables Verify; finder never saves anything | Requirements decided per application; questions saved |
| Review | Keep place across a day away | Lost position and filters | **Built:** URL state, scroll memory, focus return | Queue state | Queue | Browser Back | — | Returns that land on the same person |
| Today / inbox | See commitments needing attention | Scattered across pages | Planned: digest of waiting applications, unanswered questions, stale offers | Queue counts, timestamps | Today | Read-only | Shows counts only when sources load; names missing sources | Time to first action |
| Requisitions | Write requirements | Free-text skills only | Planned: suggest requirement wording from the job description | Job text | Requirements editor (API built, editor not) | Recruiter accepts each | Keep manual list | Requirements per job |
| Sourcing / CRM | Re-engage past candidates | Manual search | Planned (licensed data only) | Vault | Talent | Recruiter approves outreach in Approvals | Manual search | Re-engaged per role |
| Pipeline | Move people | One by one | **Built:** bulk move with named preview, skips illegal moves, retry failures | Selection | Queue bulk bar | Explicit confirm | Per-person failure list | Bulk moves without correction |
| Email / scheduling | Draft replies, offer times | Typing | Existing drafts go to Approvals | Thread, calendar | Approvals | Approve before send | Manual compose | Approved vs edited drafts |
| Interviews / debriefs | Summarise feedback | Reading notes | Planned: cite notes in a summary | Scorecards | Debrief | Hiring manager edits and confirms | Raw notes | Debrief completion |
| Offers | Draft offer | Templates | Planned: none until pay data is governed | — | — | — | — | — |
| Candidate portal | Know what happens next | Status only | Planned: plain next-step text per stage | Stage | Portal | Recruiter-approved templates | Generic status | Portal questions per application |
| Reports | Explain a decision | No decision record | **Built:** requirement decisions with quotes and timeline entries | Checks, notes | History | Read-only | — | Decisions with evidence |
| Admin / integrations | Connect boards and ATSs | Setup | Out of scope here | — | Settings | Admin | — | — |

## Trust checks implemented

- Server-side tenant scope before every read and write (resume, notes, checks, summaries).
- Private notes are visible only to their author; team notes add a content-free timeline entry.
- Requirement checks refuse evidence from a resume other than the one the application used (409).
- Stale writes are refused (409) for both stage moves and requirement decisions.
- CSV export carries queue fields only and neutralises spreadsheet formulas from applicant text.

# Application review redesign (IATS-257)

Progress file for the product-wide redesign that starts with application review. Last updated
2026-12-17. Everything below separates **measured** results (from commands actually run) from
**targets**. Automated timings are not usability research.

## The promise

A recruiter comes back after a day away, sees which hiring commitments need attention, checks the
evidence and acts without losing their place. A candidate knows what happens next. A hiring
manager can explain a decision.

## What changed

| Area | Change | Status |
|---|---|---|
| Review workspace `/recruiter/applications` | One job's applications as a queue beside the selected person's resume (centre) and requirements, questions and notes (right). URL holds job, view, filter, order and person. | Implemented, verified |
| Requirement evidence | Rules-based finder (not a model) links each job requirement to resume lines: Evidence found / Unclear / Conflicting / Not mentioned / Not read. A person decides Verify / Ask / Not shown. | Implemented, verified |
| Data layer | `application_requirement_checks` (V30), note visibility, `job_requirements` (job-service V10), resume text and candidate summaries endpoints, optimistic concurrency on stage moves and checks, paging for large queues. | Implemented, verified locally |
| Permissions | Stage moves and requirement decisions need RECRUITER, TENANT_ADMIN or SUPER_ADMIN. Hiring managers read and add notes. | Implemented, verified (403 for HM) |
| Shell | 64px rail with tooltips, "More" panel for the other 14 areas, compact page header, "New job" only on Jobs. | Implemented, smoke-tested on 30 routes |
| Tokens | Motion bands (110/170/230ms, 1600ms emphasis), enter/exit easing, row heights 40/48, `accent-ink`, `highlight`, `selected`; success and warning text moved to 800 shades for AA on the page background. | Implemented, unit-tested |
| Applicants list `/recruiter/jobs/[id]/applications` | "Review applications" action; every Review link opens the workspace on that application; unreadable resumes show "Resume not read" and "Trust: not checked" instead of "Fit 0" and "no flags". | Implemented, verified |
| Candidate page | Resume text shown (or why it is not), job title instead of the raw id, "Review application" action. | Implemented, verified |
| Approvals | The AI-draft queue keeps its route and is titled "Approvals" to match the rail. | Implemented |

## Measured results (local stack, synthetic data, 2026-12-17)

- Baseline (before): the review task could not be completed. The candidate page showed "Resumes
  load via the candidate-service detail endpoint. Wire the viewer next.", there was no note UI, no
  requirement verification, no next/previous, Back returned to the list at the top, and the Fit
  column showed "Fit 0 · Low confidence" for an unreadable resume. About 9 list rows were visible at
  1366×768 (rows about 65px). Screens: `baseline/` in the project files.
- After: the full task (open Needs review → resume → Kafka evidence → cite → question → note →
  advance → next → Back) passes in Chromium at 1366×768 with 8 actions and 2 text entries.
- Rows fully visible in the queue at 1366×768: 12 (target ≥10).
- Browser journeys: `e2e/review-workspace.e2e.mjs`, 10 of 10 pass (journey, four evidence cases,
  duplicate names and two applications, failed write with retry, stale move, cross-firm read,
  row count, 390px, reduced motion, axe WCAG 2.x A/AA serious+critical).
- Unit tests: recruiter app 259 pass, 0 fail (evidence, queue and CSV tests among them); `packages/ui` 23 pass. Type check, lint and `next build` pass. The browser suite also passes against the production build, where the 2,065-application queue loads in 1.0s.
- Large queue: 2,000 generated people plus the named cases (2,065 applications). Page load 1.9s on
  the Next dev server; 1,007 in Needs review rendered; 40 rapid J presses with the detail pane
  matching the URL every time; filter 60ms. Dev-server numbers, not production.
- Cross-firm: tenant B reading tenant A's notes or resume returns 404 at the service and through the
  app proxy.

## Not done, blocked or deferred

- **Independent reviews:** checkpoints 1 and 2 done on 2026-12-17 (ChatGPT and Grok, run in the
  product owner's Chrome). Both picked the wide-resume layout; the build moved to a hybrid and took
  the move-safety, counter, evidence-icon, wording and shortcut fixes. See `reviewers.md`.
  Checkpoint 3 (eight product-wide screens and the colour tokens) done the same day; both kept the
  palette and contrast, and the quick fixes they agreed on are in (see `reviewers.md`).
- Fixed in six follow-up rounds on 2026-12-17 (before/after screenshots in the project's
  `design/review-redesign/rounds/r1` to `r6`): labelled, expandable nav rail (compact by default
  on the review screen); keyboard-scrollable tables; Settings shows held items, history and
  reconnect steps for a broken connection (the sign-in itself still needs a live connector, so
  "Start sign-in" stays disabled); live interviews ahead of the sample time finder; Reports say
  where the funnel stops and empty tables give a next step; Jobs show people waiting for review,
  in progress, last activity and time open, with search; Candidates flag people who share a name;
  one "what agents do without asking" summary on AI Employees; collapsible Questions and Notes
  (remembered per device, N reopens Notes); move buttons hidden for hiring managers when signed
  in (the server still refuses with 403); the review queue no longer overflows by 1px on phones.
- Still not done: opening the original resume file from review (no recruiter download endpoint);
  client and owner columns on Jobs (jobs store no client or owner name yet). Colour: the darker
  coral text #A83220 for small labels is a brand call, left to the product owner (current #B93A24
  passes at 4.94:1).
- The hiring-manager view was checked by unit test only: the local test stack runs without
  sign-in, so no signed-in hiring-manager session was walked in the browser.
- Not re-designed beyond the changes above: Offers/Placements, Sourcing, Talent and the candidate
  portal keep their old layouts. See `capabilities.md`.
- The Fit score itself is unchanged apart from the unreadable case. See `fit-score-audit.md`.
- No virtualisation: 1,000+ rows render as DOM nodes. Fine at 2,000 in Chromium; needs a check on
  low-end laptops.
- **Java tests: SKIPPED.** `gradlew test` could not download test dependencies (Maven Central
  answered 429 twice), and the integration tests need Docker, which this container lacks. Main code
  compiles and the services ran; behaviour was exercised with curl and the browser suite. No Java
  tests were added for the new endpoints yet; that is the first follow-up.
- Translations, DST and offline were not exercised; timestamps are relative ("3d") and
  locale-formatted.

## Run it locally

1. Postgres 16 on 127.0.0.1:5432 with role and database `jobocate`.
2. Start job-service, candidate-service and application-service with
   `SPRING_FLYWAY_BASELINE_VERSION=0 JOBOCATE_ALLOW_HEADER_TENANT=true JOBOCATE_OUTBOX_PUBLISHER_ENABLED=false`.
3. `PGPASSWORD=... node scripts/review-seed/seed-local.mjs` (local only; cleans and fills two
   synthetic test tenants). `REVIEW_SEED_PEOPLE=2000` for a large queue.
4. Recruiter app: `JOB_SERVICE_URL`, `CANDIDATE_SERVICE_URL`, `APPLICATION_SERVICE_URL`,
   `RECRUITER_TENANT_ID=aaaaaaaa-aaaa-4aaa-8aaa-000000000001`,
   `RECRUITER_DEMO_USER_ID=aaaaaaaa-aaaa-4aaa-8aaa-0000000000a1`, then `pnpm dev` on port 3001.
5. Open `/recruiter/applications`. Browser suite: `node --test e2e/review-workspace.e2e.mjs`.

## Rollback

Migrations only add a table, a nullable-default column, a length check and one enum value
(`REQUIREMENT_CHECKED`). Rolling back the code leaves them unused. To remove them: drop
`application_requirement_checks` and `job_requirements`, drop `application_notes.visibility`, and
restore the previous `chk_timeline_entry_type` after deleting `REQUIREMENT_CHECKED` rows.

## Files in this folder

- `capabilities.md` – route and capability table, role map.
- `ai-coverage.md` – where AI helps per module, with controls and failure paths.
- `research.md` – product research log.
- `layout-decision.md` – the two layouts and why A won.
- `fit-score-audit.md` – the existing Fit and Trust scores.
- `reviewers.md` – reviewer packets and the review log.

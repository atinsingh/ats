# Capabilities, routes and roles (IATS-257)

Decision key: **Preserve** (keep as is), **Improve** (same purpose, better), **Consolidate** (merge
into another surface), **Add** (new), **Validate** (exists, needs proof before more work).
Status is what was checked on 2026-12-17, not what is planned.

## Recruiter app routes

| Entry point | User | Purpose | Decision | Destination | Test | Status |
|---|---|---|---|---|---|---|
| `/recruiter/applications` | Recruiter | Review one job's applications with evidence, questions, notes, stage moves | Add | Same | e2e journey + 9 cases | Verified |
| `/recruiter/jobs/[id]/applications` | Recruiter, HM | Applicant board and list | Consolidate | Board stays for overview; every Review link opens the workspace | Manual browser check | Verified |
| `/recruiter/candidates/[id]` | Recruiter, HM | Person profile | Improve | Shows resume text, job title, link to review | Manual browser check | Verified |
| `/recruiter/review` | Recruiter | Approve AI drafts before they reach anyone | Preserve (renamed Approvals) | Same | Smoke | Renders |
| `/recruiter/today` | Recruiter | Command center | Improve | Should lead with commitments needing attention | Smoke | Deferred |
| `/recruiter/inbox` | Recruiter | Messages | Validate | Same | Smoke | Deferred |
| `/recruiter/jobs`, `/jobs/new`, `/jobs/[id]` | Recruiter | Jobs and requisitions | Improve | Requirements editor for `job_requirements` | Smoke | Deferred (API exists, no editor yet) |
| `/recruiter/candidates` | Recruiter | People search | Preserve | Same | Smoke | Renders |
| `/recruiter/interviews`, `/offer`, `/debrief` | Recruiter, HM | Scheduling and debriefs | Validate | Same | Smoke | Deferred |
| `/recruiter/submittals` | Recruiter | Client submittals | Preserve | Same | Smoke | Renders |
| `/recruiter/clients`, `/sourcing` | Recruiter | Clients and client sourcing | Preserve | Same | Smoke | Renders |
| `/recruiter/reports`, `/database-health`, `/ranking-proof` | Recruiter, admin | Reports | Validate | Same | Smoke | Deferred |
| `/recruiter/pipeline` | Recruiter | Cross-job pipeline | Consolidate | Candidate for merging into the workspace's "All open" view | Smoke | Deferred |
| `/recruiter/talent` | Recruiter | Vault search and ranking | Validate | See Fit audit | Smoke | Deferred |
| `/recruiter/trust` | Recruiter | Trust review | Validate | Same | Smoke | Deferred |
| `/recruiter/screens` | Recruiter | AI phone screens | Validate | Same | Smoke | Deferred |
| `/recruiter/sequences` | Recruiter | Templates and sequences | Validate | Same | Smoke | Deferred |
| `/recruiter/placements`, `/checks` | Recruiter | Placements, background checks | Preserve | Same | Smoke | Renders |
| `/recruiter/import` | Admin | Imports | Preserve | Same | Smoke | Renders |
| `/recruiter/dashboard`, `/agency`, `/agents` | Owner | Business views, AI Employees | Validate | Remove decorative KPIs | Smoke | Deferred |
| `/recruiter/privacy`, `/activity` | Admin, compliance | Privacy requests, audit log | Preserve | Same | Smoke | Renders |
| `/recruiter/settings` | Admin | Settings and connections | Preserve | Same | Smoke | Renders |
| `/recruiter/applications/export` | Recruiter | CSV of the queue as filtered (queue fields only) | Add | Same | CSV unit test | Implemented |

Smoke = loads at 1366×768 with HTTP 200, an h1, no page errors and no horizontal scroll (30 of 30
routes passed). Candidate portal and careers site are in other apps and were not changed.

## APIs added

| Service | Endpoint | Roles |
|---|---|---|
| application | `GET/POST /api/v1/applications/{id}/notes` (TEAM or PRIVATE) | Recruiter, HM, admins |
| application | `GET /api/v1/applications/{id}/requirement-checks` | Recruiter, HM, admins |
| application | `PUT /api/v1/applications/{id}/requirement-checks/{key}` (expectedVersion) | Recruiter, admins |
| application | `POST /api/v1/applications/requirement-checks/summary`, `POST /by-candidates` | Recruiter, HM, admins |
| application | `POST /api/v1/applications/{id}/status` now takes `expectedVersion`; 409 on a stale move | Recruiter, admins |
| application | `GET /api/v1/jobs/{id}/applications?page=` | Recruiter, HM, admins |
| candidate | `GET /api/v1/candidates/{id}/resume`, `POST /api/v1/candidates/summaries` | Recruiter, HM, admins |
| job | `GET/PUT /api/v1/jobs/{id}/requirements` | Recruiter, HM, admins |

Every query is scoped by the tenant from server-side auth; another firm's ids return 404.

## Roles in the review workspace

| Role | Sees | Can do | Cannot do |
|---|---|---|---|
| Recruiter | Queue, resume text, requirement decisions, team notes, own private notes, history | Verify / Ask / Not shown, save questions, notes, move stages, bulk move with preview | See other people's private notes |
| Tenant admin, super admin | Same as recruiter | Same as recruiter | Same |
| Hiring manager | Queue, resume, decisions, team notes | Add notes | Move stages or record decisions (server 403). UI still shows the buttons: open item |
| Interviewer, candidate, finance, compliance | Nothing here | — | Application endpoints refuse these roles |

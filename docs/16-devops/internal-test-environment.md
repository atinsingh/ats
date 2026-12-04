# Internal test environment (IATS-220)

The whole product on one machine, with real sign-in, a demo firm and made-up candidates, so the
team can test before the Dec 13 go-live. Nothing here is production: never load real candidate
data, and background checks go to the built-in test partner only.

## Start it

```sh
scripts/test-env/up.sh          # first run writes infra/test-env/.env with random secrets
scripts/test-env/down.sh        # stop; add --wipe to delete all data
```

Needs Docker with Compose v2, Java 21, Go 1.23 and Node 20+ with pnpm, and about 8 GB of free
memory. `up.sh` builds the service jars on the host, builds images, starts everything, waits for
the services and seeds the demo firm. The seed is safe to run again.

| What | Where |
|---|---|
| Recruiter app | http://localhost:3001 |
| Public apply page | http://localhost:3000/apply/&lt;job id&gt; (links printed by the seed) |
| Keycloak admin | http://localhost:8180 (`admin`, password in `infra/test-env/.env`) |

Tester accounts (password is `TESTER_PASSWORD` in `infra/test-env/.env`):

| Sign-in | Can do |
|---|---|
| `riley.recruiter` | Recruiter work: jobs, pipeline, vault ranking, submittals, interviews |
| `sam.recruiter` | Same, plus interviewer and hiring manager (second panel member) |
| `avery.admin` | Firm admin: privacy requests, retention, audit log, waiting period for checks |
| `insyght.staff` | Insyght staff (SUPER_ADMIN): background check partner settings |

### On a shared machine

Put a TLS proxy (Caddy or nginx) in front of ports 3001, 3000 and 8180, then in
`infra/test-env/.env` set the three `PUBLIC_*_URL` values to the https addresses, set
`JOBOCATE_ENVIRONMENT=internal-test` (services then require https and refuse dev identity
headers and dev secrets) and re-run `up.sh`. Keep the `*_BIND` values at `127.0.0.1` when the
proxy runs on the same machine.

## The shared VM (decided 2026-12-03)

One Ubuntu 24.04 VM in a Canadian region (about 4 vCPU, 16 GB RAM, 80 GB disk), with three DNS
names pointing at it, for example `app.test.insyght.ai` (recruiter app), `apply.test.insyght.ai`
(apply page) and `login.test.insyght.ai` (sign-in). Then on the VM:

```sh
bash scripts/test-env/vm-setup.sh app.test.insyght.ai apply.test.insyght.ai login.test.insyght.ai <branch>
```

It installs Docker and the build tools, opens only ports 22, 80 and 443, puts Caddy (automatic
Let's Encrypt certificates) in front of the apps, switches the services to `internal-test` mode
(https only, no dev identity), and runs `up.sh`. The Keycloak admin console is not public; reach
it with `ssh -L 8180:127.0.0.1:8180 <vm>`. Re-run `scripts/test-env/up.sh` after pulling new code.

## How sign-in works

- The recruiter app sends people to Keycloak (authorization code with PKCE). Tokens stay on the
  server in an encrypted, http-only cookie; the browser never sees them.
- Browser-side calls go through `/api/svc/<service>/…` on the recruiter app, which adds the
  person's token and drops any identity headers the browser sent.
- Every service reads the firm from the token's `tenant_id` claim and the person from `sub`.
  The acting-user header that controllers read is now pinned to that person, so it can't be
  left out or forged.
- Without `RECRUITER_OIDC_ISSUER` the app still runs in local demo mode (no sign-in, dev headers),
  which only a local service accepts.

## Readiness checklist (2026-12-01)

Works end to end in a browser, signed in through Keycloak:

- [x] Sign in, sign out (ends the Keycloak session too), session refresh
- [x] Command center, Jobs, Candidates, Pipeline, Clients, Submittals, Talent search pages load on real data
- [x] Public apply link: resume + consent, lands on the job as a new applicant
- [x] Archive import (CSV + PDF/Word resumes); resumes are read by the worker
- [x] Vault ranking for a job, with Fit Score, confidence and Trust level
- [x] Database Health Report: counts, readability, same phone under two names flagged
- [x] Review queue: approving a submittal records who approved it
- [x] Activity log names the person who moved each application
- [x] Interviews: this week's real interviews; kit and panel saved
- [x] Privacy requests, retention and background checks screens load for the firm admin

Test suites on the integrated branch: TypeScript, lint, 198 web tests, Go, 61 worker tests and
all Java modules pass, except 2 known Certn webhook tests in application-service (being fixed on
PR #72).

Known gaps testers will see:

- The interview time finder and scorecard panel on the Interviews page are still labelled samples.
- Job applicant cards show "Application" rather than the candidate's name.
- Human-made submittals are labelled "Drafted by the Submittal agent" in the Review queue.
- Recruiters can download a resume only on a laptop run; presigned links point at the internal
  file store address on a shared machine.
- No email goes out (notifications are logged only), and background checks use the test partner.
- `insyght-core` (the future single backend) is not part of the environment.

## Tester script (about 30 minutes)

Write down anything confusing, slow or wrong, with the time and the page.

1. **Sign in** as `riley.recruiter`. You land on the Command center.
2. **Jobs**: open *Senior Java Developer*. Check the details and the applicants board.
3. **Find in your database**: from the job, open *Find in your database* and press *Rank my
   database*. Do the top people make sense? Open the reasons. Two people have the same phone
   number: is the Trust level a fair nudge, not a verdict?
4. **Apply as a candidate**: open the apply link for the job in a private window, apply with any
   PDF resume of a made-up person, then find the new applicant on the job.
5. **Pipeline**: move one applicant forward a stage, then check the Activity log says it was you.
6. **Review queue**: approve the waiting submittal for Jordan Patel. Check Submittals afterwards.
7. **Interviews**: find tomorrow's interview. (The time finder below it is a sample.)
8. **Import**: import a small CSV of made-up people with a couple of PDF resumes.
9. **Reports → Database health**: do the numbers match what you imported?
10. **Sign out**, sign in as `avery.admin`, open **Privacy**: log an access request for one person
    and check the due date; look at the retention rule.
11. As `avery.admin`, open **Background checks** for Casey Okafor (offered) and order a check
    from the test partner. Nothing reaches a real person.
12. Sign out. Going back to any page should ask you to sign in.

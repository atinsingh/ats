# End-to-end tests

Browser tests for the staffing-firm flows, run against the internal test environment.

```bash
scripts/test-env/up.sh                 # starts the stack and seeds the demo firm
pnpm --filter @jobocate/e2e exec playwright install chromium   # once per machine
pnpm --filter @jobocate/e2e e2e --project static   # no stack needed: migration checks
pnpm --filter @jobocate/e2e e2e --project stack    # the whole stack, about 3 minutes
```

Tests read `infra/test-env/.env` for the tester password and URLs. Override with
`E2E_RECRUITER_URL`, `E2E_PORTAL_URL` and `E2E_KEYCLOAK_URL` for a shared machine.

Some tests change the seeded data (for example, approving the seeded submittal or ordering a check
for Casey Okafor). Run again on the same environment and they accept the already-changed state or
skip with a reason. Re-seed with `scripts/test-env/up.sh` for a clean run.

The tenant isolation test creates a Keycloak user `e2e.otherfirm` in a second firm.

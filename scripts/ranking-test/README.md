# Ranking test on past placements

Phase 2 gate: does the Fit Score find the people a firm actually placed better than a plain keyword
search? This script replays the firm's past orders against the vault as it was at the time and writes
a report. It is read only: GETs, plus the read-only `POST /api/v1/fit/backtest` (IATS-213).

## Run against a firm's tenant

```sh
RANKING_TEST_TOKEN=<recruiter token for the firm> node scripts/ranking-test/run.mjs \
  --candidates <candidate-service URL> --applications <application-service URL> --jobs <job-service URL> \
  --as-of placed --k 10 --out ranking-test
```

- `--as-of placed` (default): the vault when the placement was made.
- `--as-of opened`: the vault when the order was published. The strict "talent you already owned" test;
  placed people who arrived later show as not in the vault at the time.
- Each order's skills are the must-haves. Orders with no skills, or never published (with `opened`), are
  skipped and listed in the report.

## Orders from an archive export

When the orders live in the firm's old ATS, write them as JSON and pass `--cases`:

```json
{"cases": [{"label": "Java dev, Bank X, 2025-03", "asOf": "2025-03-01T00:00:00Z",
  "requirements": {"required": ["java", "kafka"], "niceToHave": ["aws"], "minYears": 5},
  "placedCandidateIds": ["<candidate id after import>"]}]}
```

## Local run

`--dev-tenant <tenant id>` sends dev headers instead of a token, and only works when every URL is
localhost.

## Output

`ranking-test.md` (order titles, ranks and counts; no names or resume text) and `ranking-test.json`
(adds candidate IDs). The output folder is git-ignored. Don't commit or share it outside the firm.

## Tests

`node --test scripts/ranking-test/test/lib.test.mjs`

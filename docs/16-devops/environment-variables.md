# Environment variable strategy

## Layers

1. **Infrastructure defaults** — `infra/docker/docker-compose.yml` sets hostnames and ports for local stacks (Postgres, Redis, Kafka, OpenSearch, MinIO).
2. **Repo-root `.env`** — optional single file for local overrides; **not committed**. Copy from `.env.example`.
3. **Per-runtime config** — production uses **12-factor** env vars or cloud parameter stores (SSM, Secrets Manager). Terraform outputs feed CI/CD.

## Naming conventions

- Prefix by system: `POSTGRES_*`, `KAFKA_*`, `OPENSEARCH_*`, `S3_*`, `REDIS_*`, `OTEL_*`.
- Prefix by service role: `JOB_SERVICE_*` only when necessary; prefer generic `SPRING_*` for Spring Boot.
- **Tenant context** is never taken from client-supplied headers alone; it must come from **signed JWT** (`tenant_id`) or internal service identity after gateway validation.

## Shared cross-cutting variables

| Variable | Purpose |
|----------|---------|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | OTLP endpoint (e.g. `http://localhost:4317`) |
| `OTEL_SERVICE_NAME` | Logical service name in traces |
| `KAFKA_BOOTSTRAP_SERVERS` | Broker list |
| `REDIS_URL` | Redis connection URL |
| `OPENSEARCH_URL` | OpenSearch HTTP endpoint |
| `S3_ENDPOINT` | S3 API endpoint (MinIO locally) |
| `S3_BUCKET_RESUMES` | Resume object bucket |
| `DATABASE_URL` or `SPRING_DATASOURCE_URL` | JDBC URL to Postgres |
| `JOBOCATE_JWT_SECRET` | Shared HS256 secret for demo JWT issuance and validation across Java services. Once a sign-in provider (`JOBOCATE_OIDC_ISSUER`) is set, HS256 tokens are refused everywhere except `JOBOCATE_ENVIRONMENT=local` (IATS-231). Tokens without an expiry are always refused. |
| `JOBOCATE_ALLOW_HEADER_TENANT` | Defaults to `false` (IATS-231). `make java` sets it to `true` with `JOBOCATE_ENVIRONMENT=local`; never set it in a shared or hosted environment |
| `APPLICATION_SERVICE_INTERNAL_URL` | candidate-service only: where it asks application-service for a person's pipeline data, used by access exports and the retention purge (IATS-232). Unset means exports stay open as "not collected" and nobody is purged |
| `JOB_SERVICE_INTERNAL_URL` | application-service only: where it asks job-service how a client wants candidates' names shown before it makes a shortlist link (IATS-271). Unset or unreachable means no shortlist link can be made (fails closed) |
| `CANDIDATE_SERVICE_INTERNAL_URL` | application-service only: where it reads a person's name on record to mask it on an initials-only shortlist link (IATS-271). Unset or unreachable means no initials-only link can be made (fails closed) |
| `ATS_CORE_INTERNAL_URL` | application-service only: where it reads the firm's display name (tenants table in ats-core-service) for a shortlist link, for the caller's own tenant (IATS-271). Unset or unreachable means no shortlist link can be made (fails closed) |
| `INGEST_TOKEN` | resume-ingestion-service only: required bearer token for its internal endpoints. Unset means the service answers 503 (IATS-231) |

## Frontend (Next.js)

- `NEXT_PUBLIC_API_BASE_URL` — BFF or API gateway base URL.
- `NEXT_PUBLIC_JOB_SERVICE_URL` — `job-service` base URL for job detail pages (e.g. `http://localhost:8082` when running that service directly).
- `NEXT_PUBLIC_APP_ENV` — `local` \| `staging` \| `prod` (non-secret).

Server-only:

- `AUTH_SECRET` — session / cookie signing (admin & recruiter apps).
- `TENANT_AUTH_ISSUER` — OIDC issuer URL for `tenant-auth-service`.
- `SEARCH_GATEWAY_URL` — Go `search-gateway` base URL for `job-portal-web` `/api/search/jobs` proxy (e.g. `http://localhost:7070`).
- `PORTAL_SEARCH_TENANT_ID` — Demo tenant UUID for local SERP; replace with session-derived tenant in production.

## Microsoft 365 mail and calendar (application-service, IATS-249)

Off unless `JOBOCATE_M365_ENABLED=true` and every value below is set. Each recruiter connects
their own mailbox; nothing is sent until a person approves a draft and presses Send.

- `JOBOCATE_M365_CLIENT_ID`, `JOBOCATE_M365_CLIENT_SECRET` — the Azure app registration
  (Microsoft Entra ID > App registrations). Delegated Graph permissions: `User.Read`,
  `Mail.Send`, `Calendars.Read`, `offline_access` (secret).
- `JOBOCATE_M365_REDIRECT_URI` — the recruiter web address `https://<host>/recruiter/settings/m365`,
  registered as a Web redirect URI on the app.
- `JOBOCATE_M365_DIRECTORY` — `organizations` (default, any work account) or one directory id.
- `JOBOCATE_M365_TOKEN_KEY` — 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts stored
  refresh tokens and signs sign-in state. Changing it disconnects every mailbox (secret).
- `JOBOCATE_M365_AUTHORITY_URL`, `JOBOCATE_M365_GRAPH_URL` — Microsoft's defaults; point at a
  stand-in in tests.

## Bullhorn sync (application-service, IATS-244)

Off unless `JOBOCATE_BULLHORN_ENABLED=true` and every value below is set. One firm per deployment
for the pilot. Secrets come from the secret store.

- `JOBOCATE_BULLHORN_TENANT_ID` — the pilot firm's Insyght tenant id. Only this firm syncs.
- `JOBOCATE_BULLHORN_CLIENT_ID`, `JOBOCATE_BULLHORN_CLIENT_SECRET` — the OAuth client Bullhorn
  Support issues for the firm (secret).
- `JOBOCATE_BULLHORN_USERNAME`, `JOBOCATE_BULLHORN_PASSWORD` — the firm's dedicated Bullhorn API
  user (secret).
- `JOBOCATE_BULLHORN_LOGIN_INFO_URL` — defaults to Bullhorn's `loginInfo`; point at a stand-in in tests.
- `JOBOCATE_BULLHORN_SUBSCRIPTION_ID` — event subscription name (default `insyght`).
- `JOBOCATE_BULLHORN_POLL_DELAY_MS` — time between sync passes (default 60000).
- `jobocate.bullhorn.status-map` — the firm's JobSubmission status words, e.g.
  `Submitted=CLIENT_REVIEWING;Interview Scheduled=INTERVIEW;Offer Extended=OFFER;Client Rejected=CLIENT_PASSED`.

## Agency mail: send from Insyght, capture replies (IATS-273)

Off (fails closed) until `JOBOCATE_MAIL_KEY`, `JOBOCATE_MAIL_INBOUND_HOST` and `JOBOCATE_MAIL_SPF` are
set. Runbook: [`agency-mail-domains.md`](./agency-mail-domains.md).

application-service:

- `JOBOCATE_MAIL_KEY` — 32 or more random bytes, base64 (`openssl rand -base64 32`). Encrypts each
  agency's DKIM private key and the thread tokens, and signs send approvals. Changing it makes every
  stored DKIM key unreadable, so every agency must register again (secret).
- `JOBOCATE_MAIL_KEY_PREVIOUS` — during a rotation only: the old key, to open values not yet resealed (secret).
- `JOBOCATE_MAIL_RESEAL_ON_START` — `true` reseals every DKIM key and thread token with the current key at start-up.
- `JOBOCATE_MAIL_INBOUND_HOST` — the MX host agencies point `reply.<domain>` at, e.g. `mx.insyght.app`.
- `JOBOCATE_MAIL_SPF` — the SPF mechanism for the relay, e.g. `include:_spf.relay.example` or
  `ip4:203.0.113.10`. Shown to agencies and checked on verify.
- `JOBOCATE_MAIL_PLATFORM_DOMAINS` — domains no agency may register (default `insyght.app,jobocate.com`).
- `JOBOCATE_RECRUITER_APP_URL` — recruiter app address for the "reply in Insyght" link in the copy.
- `JOBOCATE_MAIL_DKIM_SELECTOR_PREFIX` — default `insyght`; the selector is the prefix plus `yyyyMM`.
- `JOBOCATE_MAIL_QUEUE_HOUR` — the daily queue hour (default `8`) in each recruiter's zone, used for
  `captured_before_next_queue` in the audit export.
- `JOBOCATE_MAIL_RETENTION_DAYS` — days before message bodies are purged (default `90`).
- `JOBOCATE_INBOUND_TOKEN` — the token inbound-mail-service presents. It opens only
  `POST /internal/v1/inbound-mail` and `POST /internal/v1/inbound-mail/recipients`; set the same value
  on both services, never the full internal token (secret).
- `JOBOCATE_MAIL_CLASSIFY_PER_HOUR` — most AI proposals per firm per hour (default 200); beyond it, and
  for unmatched mail failing DMARC, a person reads the reply with no proposal.
- `JOBOCATE_ERASURE_KEY` — 32+ random bytes, base64, the same on candidate-service and
  application-service. Keys the HMAC fingerprints of an erased person's name and address in
  `candidate.erased`; without it unmatched mail is left to the 90-day purge (secret).
- `NOTIFICATION_SERVICE_INTERNAL_URL` — where application-service relays signed mail. Unset means
  nothing can be sent (503 `MAIL_NOT_CONFIGURED`).

notification-service (generic SMTP relay; unset host keeps the log-only dispatcher):

- `JOBOCATE_SMTP_HOST`, `JOBOCATE_SMTP_PORT` (default 587) — the relay. Locally Mailpit: `localhost` and `1025`.
- `JOBOCATE_SMTP_USERNAME`, `JOBOCATE_SMTP_PASSWORD` — relay credentials (secret).
- `JOBOCATE_SMTP_STARTTLS` — `REQUIRED` (default), `OPTIONAL` or `OFF` (local Mailpit only).
- `JOBOCATE_SMTP_FROM` — default From for ordinary notifications.
- `JOBOCATE_SMTP_TIMEOUT_MS` — connect, read and write timeout (default 15000).

inbound-mail-service (Go):

- `SMTP_ADDR` (`:2525`; port 25 is mapped to it in front), `SMTP_HOSTNAME` (greeting name, the MX host),
  `HTTP_ADDR` (`:8097`, health).
- `APPLICATION_SERVICE_INTERNAL_URL`, `JOBOCATE_INBOUND_TOKEN` — required; it refuses to start without them.
- `INBOUND_ENV` — `local` allows starting without STARTTLS certificates; anything else requires them.
- `INBOUND_MAX_FAILED_RCPT_PER_SESSION` (5), `INBOUND_MAX_FAILED_RCPT` (50 per `INBOUND_FAILED_RCPT_WINDOW`, default 10m, at most 30m), `INBOUND_RELAY_CEILING_OVERRIDES` (`CIDR=limit,...`),
  `INBOUND_MAX_CONCURRENT_DATA` (32), `INBOUND_PROXY_MAX_PENDING` (64).
- `INBOUND_MAX_BYTES` (15728640), `INBOUND_MAX_RECIPIENTS` (20), `INBOUND_LOOKUP_CACHE_TTL` (5m).
- Limits: `INBOUND_MAX_CONNECTIONS`, `INBOUND_MAX_CONCURRENT_DATA`, `INBOUND_DATA_BYTE_BUDGET`,
  `INBOUND_DATA_DEADLINE`, `INBOUND_MAX_FAILED_RCPT_PER_SESSION`, `INBOUND_MAX_FAILED_RCPT`,
  `INBOUND_FAILED_RCPT_WINDOW`, `INBOUND_RELAY_CEILING_OVERRIDES` and the per-network settings: the
  full table with defaults is in `services-go/inbound-mail-service/README.md`.
- `INBOUND_TRUSTED_PROXY_CIDRS` — load balancers allowed to send a PROXY header (empty = PROXY off);
  `INBOUND_PROXY_HEADER_TIMEOUT` (3s, at most 30s).
- `INBOUND_TLS_CERT_FILE`, `INBOUND_TLS_KEY_FILE` — optional STARTTLS (both or neither).
- `LOG_LEVEL`.

## Go services

- Use `LOG_LEVEL` (`debug`, `info`, `warn`, `error`).
- `HTTP_ADDR` (e.g. `:8080`) for bind address.
- OpenSearch and Kafka URLs match compose service DNS names when running in Docker network; use `localhost` when running on host.

## Python workers

- `KAFKA_CONSUMER_GROUP`, `KAFKA_TOPICS_RESUME_RAW`, `KAFKA_TOPICS_EMBEDDING_REQUEST`.
- Model endpoints (if calling external APIs) via `EMBEDDING_MODEL_ENDPOINT` — never hardcode keys in repo.

## Rotation & secrets

- Database passwords, Kafka SASL, and S3 keys are **secrets**; inject via CI/CD or ECS/K8s secrets.
- Document **required** vs **optional** vars in each service README (short table).

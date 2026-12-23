# inbound-mail-service

Inbound SMTP receiver for `reply.<agency-domain>` (IATS-273). Each agency points the MX of its
reply subdomain here. Client replies to a submittal thread (`s-<token>@`), to a recruiter's From
address, or to `decisions@` are parsed and posted to application-service
(`POST /internal/v1/inbound-mail`), which resolves the tenant from the recipient domain and token
rows. Nothing here decides anything: AI classification and the recruiter's confirmation happen in
application-service and the AI worker.

## What it will and will not do

- **Final destination only, never a relay.** Every `RCPT TO` is checked with application-service
  (`POST /internal/v1/inbound-mail/recipients` with `{"address": ...}`, so addresses never sit in a
  URL or an error message), cached (accepted for `INBOUND_LOOKUP_CACHE_TTL`,
  unknown for a fifth of it, failures never cached). Unknown recipients get `550 5.1.1` at RCPT
  time. A lookup failure gets `451 4.4.3` so the sender retries (fail closed). No AUTH is offered.
- **No backscatter.** The message is posted to application-service before the `250`; a refusal is
  given in the SMTP session (`550` for 404/4xx, `451` for 5xx or network errors, including a
  wrong internal token). The service never generates bounce mail.
- **One agency per transaction.** Once a recipient is accepted, a recipient on another domain gets
  `452 4.5.3` so the sender sends it separately; a payload never mixes two agencies' recipients.
- **Strict headers.** Exactly one `From` field holding exactly one address, and at most one
  `Subject`, `Date`, `Message-ID`, `In-Reply-To`, `References`, `To` and `Cc`; anything else is
  refused with `550 5.6.0` (RFC 5322 3.6, RFC 7489 6.6.1). The DMARC From domain is taken after the
  last `@` and IDNA-normalised; a quoted or multi-`@` local part or an invalid domain records DMARC
  `permerror`, never `none`.
- **Real client addresses behind a load balancer.** Rate limits and SPF need the client's own IP.
  Either run the receiver where it sees the source IP (a network load balancer that preserves
  it, or host networking), or enable PROXY protocol on the balancer and list its addresses in
  `INBOUND_TRUSTED_PROXY_CIDRS`. Headers are parsed by `github.com/pires/go-proxyproto` (v0.8.0).
  PROXY v1 (`TCP4`/`TCP6`) and v2 (`PROXY` command, TCP over
  IPv4/IPv6) are read from those sources only, within `INBOUND_PROXY_HEADER_TIMEOUT`. A trusted
  source that sends no header, a malformed one, `LOCAL` or `UNKNOWN` is closed; any other source
  whose first bytes are a PROXY header is closed. Without the setting, every client behind a
  balancer would share the balancer's limits. At most `INBOUND_PROXY_MAX_PENDING` connections wait
  in the header read at once. Accept errors other than a closed listener (for example running out
  of file descriptors) are retried with backoff from 5 ms to 1 s, so the listener never stops
  quietly.
- **One domain spelling.** Every domain (From for DMARC, SPF, DKIM `d=`, the posted
  `fromAddress`) is normalised once: UTS #46 nontransitional IDNA, lowercase, strict hostname
  rules. `straße.de` becomes `xn--strae-oqa.de`, never `strasse.de`. `fromAddress` is posted as
  `local@<A-label domain>`, exactly the domain DMARC used.
- **Limits.** `INBOUND_MAX_BYTES` (15 MB default) at DATA (`552`), `INBOUND_MAX_RECIPIENTS`
  (`452` beyond it), 4096-byte lines, 60 s read/write timeouts. MIME walking stops at 100 parts or
  depth 10; each text part is read up to 2 MB and the body kept to 200,000 characters.
- **Text only.** `text/plain` is preferred; HTML-only mail becomes text (scripts, styles dropped,
  links kept as their words). Attachments are counted and named, never stored, opened or
  decompressed. Links are never fetched, so there is no SSRF surface.
- **Signals, not filters.** SPF (`blitiri.com.ar/go/spf`), DKIM and DMARC
  (`github.com/emersion/go-msgauth`) results are sent with the message and nothing is dropped on
  them. DMARC uses the organizational domain (public suffix list) and relaxed/strict alignment.
  `auth.spfDomain` is the domain SPF checked (MAIL FROM, or HELO for a null sender).
  `auth.aligned` is true only when SPF passed for a domain, or a DKIM signature verified for a
  `d=` domain, that is aligned with the From header domain under the domain's DMARC `adkim`/`aspf`
  modes (strict = exact domain; relaxed = same organizational domain; IDNA-normalised lowercase).
  With no DMARC record, relaxed alignment applies. If the DMARC lookup fails (temperror/permerror)
  or the From is invalid or quoted, it is never aligned. application-service should trust a From address only when `aligned` is true.
- **Automatic mail is flagged.** `autoSubmitted` only for `Auto-Submitted` other than `no`,
  `Precedence: bulk|junk|auto_reply`, or a report (DSN or MDN, `multipart/report`).
  `Precedence: list` is not automatic (a client replying through Google Groups sets it), and
  vendor headers and subjects are not used. `bounce` for a null reverse path, a report, or a
  MAILER-DAEMON/postmaster sender. Only a real `multipart/report; report-type=delivery-status`
  sets `dsnAction`: `failed` if any recipient block in its `message/delivery-status` part says
  `Action: failed`, else the first action (`delayed`, `delivered`, `relayed`, `expanded`). MDNs
  and plain messages that only claim to be bounces carry none. Bounces arrive at the VERP
  envelope `bounces+<row>-<mac>@reply.<domain>`; application-service checks that token, this
  service only passes the (lowercased) address on. application-service never classifies
  automatic mail as decisions.
- **Control characters.** NUL and other control characters are removed from every parsed text
  field (tab, line feed and carriage return are kept in bodies only).
- **Logs** carry counts, routes and auth results; addresses are masked (`d***@client.example`),
  internal-API errors are reduced to a status or a fixed message (never the URL), and bodies are
  never logged.

Message ids (`messageId`, `inReplyTo`, `references`) are sent with angle brackets, e.g.
`<abc@reply.agency.example>`. Recipients are lowercased, deduplicated and sent with `s-<token>@`
addresses first.

## Abuse limits: the model

One model, implemented in `internal/ratelimit` and applied by `internal/smtpd`:

1. **Global caps.** `INBOUND_MAX_CONNECTIONS` open connections (`421 4.7.0` at connect),
   `INBOUND_MAX_CONCURRENT_DATA` messages being parsed, checked and delivered, and
   `INBOUND_DATA_BYTE_BUDGET` bytes of bodies held in memory (`452 4.3.1`).
2. **Network levels.** Every client is counted at IPv4 /32 and /24, or IPv6 /64, /56 and /48
   (`INBOUND_IPV4_24_FACTOR`, `INBOUND_IPV6_56_FACTOR`, `INBOUND_IPV6_48_FACTOR` multiply the
   per-network values for the wider levels). A request is refused if any level is over. Each
   level's share of a global resource is clamped to a quarter of the global cap, whatever the
   factor: open connections <= `INBOUND_MAX_CONNECTIONS`/4, bodies in flight <=
   `INBOUND_MAX_CONCURRENT_DATA`/4, body bytes in flight <= `INBOUND_DATA_BYTE_BUDGET`/4. So no
   /24 or /48 can take more than its share. `config.Load` refuses per-network values above those
   fractions, and a byte budget whose quarter cannot hold one `INBOUND_MAX_BYTES` message.
   Rates (`INBOUND_CONN_PER_MINUTE`, `INBOUND_MSG_PER_HOUR`) are per level as well.
3. **Failed recipients.** One counter per network level over a short sliding window
   (`INBOUND_MAX_FAILED_RCPT` per `INBOUND_FAILED_RCPT_WINDOW`, default 50 per 10 minutes),
   checked before the recipient lookup. Below the ceiling normal SMTP applies: an unknown
   recipient gets `550 5.1.1`. At or over it, **every** `RCPT` from that network gets the same
   `450 4.7.1`, whatever the recipient, with no lookup, so the answer (and its timing) reveals
   nothing about which addresses exist. Each hit is logged as `rcpt_ceiling_hit` with the
   network key and its hit count, and counted in `inbound_rcpt_ceiling_hits_total` on
   `/metrics`. A session also ends with `421` after `INBOUND_MAX_FAILED_RCPT_PER_SESSION`
   refusals.
   **Known relays.** `INBOUND_RELAY_CEILING_OVERRIDES` raises the ceiling for listed CIDRs
   (`CIDR=limit,...`, e.g. a client's mail provider): every level inside the CIDR uses the higher
   limit, and for an address inside it only those levels count, so the relay never fills its
   neighbours' wider counters. Add one when `rcpt_ceiling_hit` keeps naming a provider's network.
4. **Slow bodies.** The body is read before a processing slot is taken, under an absolute
   deadline (`INBOUND_DATA_DEADLINE`, BDAT included; the connection is closed on expiry).
5. **Store failures** stay `451` (the sender retries); outside the limits above there is no
   special mode.
   **Residual risk:** valid mail through a relay over the ceiling is delayed by up to
   `INBOUND_FAILED_RCPT_WINDOW` (the relay retries the `450`), never lost.
6. **Memory.** The table is bounded. Idle entries not at a limit are evicted least recently used
   first (O(1)). An entry at a limit, with at least half its hourly messages or failures used, or
   with a connection or body in flight, is never evicted; when it is new and nothing can be
   evicted, the request is refused.

**Accepted risk: recruiter-address enumeration.** Below the ceiling, a sender can learn whether a
recruiter's reply address (`<name>@reply.<agency-domain>`) exists, about
`INBOUND_MAX_FAILED_RCPT` guesses per network per window. Those addresses are not secret
(they are the From of every submittal). Thread addresses (`s-<token>@`) carry a 160-bit random
token, so they cannot be guessed.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `SMTP_ADDR` | `:2525` | SMTP listen address (publish port 25 to it in production) |
| `SMTP_HOSTNAME` | `localhost` | Name in the greeting; the MX host, e.g. `mx.insyght.app` |
| `HTTP_ADDR` | `:8097` | `/healthz` and `/metrics` (in-cluster only) |
| `APPLICATION_SERVICE_INTERNAL_URL` | (required) | e.g. `http://application-service:8084` |
| `JOBOCATE_INBOUND_TOKEN` | (required, secret) | This service's own bearer token for application-service's inbound-mail routes only; application-service must be configured with the same value. `JOBOCATE_INTERNAL_TOKEN` is not read |
| `INBOUND_ENV` | `production` | `local` only on a developer machine: allows starting without a STARTTLS certificate. Any other value requires `INBOUND_TLS_CERT_FILE`/`INBOUND_TLS_KEY_FILE` |
| `INBOUND_MAX_FAILED_RCPT_PER_SESSION` | `5` | Refused recipients that end a session with `421` |
| `INBOUND_MAX_FAILED_RCPT` | `50` | Failed-recipient ceiling per network level per window; at it every RCPT from the network gets `450 4.7.1` |
| `INBOUND_FAILED_RCPT_WINDOW` | `10m` | Sliding window for that ceiling (1m..30m) |
| `INBOUND_RELAY_CEILING_OVERRIDES` | unset | `CIDR=limit,...` higher ceilings for known relays (limit from `INBOUND_MAX_FAILED_RCPT` to 10000; CIDRs must not overlap) |
| `INBOUND_IPV4_24_FACTOR` | `4` | Multiplier on the per-network values for an IPv4 /24 |
| `INBOUND_MAX_CONCURRENT_DATA` | `32` | Messages parsed, checked and delivered at once |
| `INBOUND_MAX_DATA_PER_NETWORK` | `4` | Bodies one network may send at once (at most `INBOUND_MAX_CONCURRENT_DATA`/4) |
| `INBOUND_DATA_DEADLINE` | `2m` | Absolute time to receive one body, BDAT included (1s..30m) |
| `INBOUND_DATA_BYTE_BUDGET` | `268435456` | Body bytes held in memory across all sessions; each network level may hold a quarter (which must fit one `INBOUND_MAX_BYTES` message) |
| `INBOUND_MAX_BYTES` | `15728640` | Largest message accepted |
| `INBOUND_MAX_RECIPIENTS` | `20` | Recipients per message (1..100) |
| `INBOUND_LOOKUP_CACHE_TTL` | `5m` | How long an accepted recipient is cached |
| `INBOUND_MAX_CONN_PER_IP` | `10` | Concurrent connections per IPv4 address or IPv6 /64 (at most `INBOUND_MAX_CONNECTIONS`/4) |
| `INBOUND_CONN_PER_MINUTE` | `60` | New connections per network per minute (fixed window) |
| `INBOUND_MSG_PER_HOUR` | `200` | Messages (counted at MAIL FROM) per network per hour (fixed window) |
| `INBOUND_MAX_CONNECTIONS` | `1000` | Concurrent connections from everyone together |
| `INBOUND_IPV6_56_FACTOR`, `INBOUND_IPV6_48_FACTOR` | `4`, `16` | Multipliers on the per-network limits for an IPv6 /56 and /48 |
| `INBOUND_TRUSTED_PROXY_CIDRS` | unset (PROXY off) | Comma list of load balancer addresses or CIDRs allowed to send a PROXY v1/v2 header |
| `INBOUND_PROXY_HEADER_TIMEOUT` | `3s` | Time a trusted proxy has to send its header (at most 30s) |
| `INBOUND_PROXY_MAX_PENDING` | `64` | Connections allowed in the PROXY header read at once; accepting pauses while full |
| `INBOUND_TLS_CERT_FILE`, `INBOUND_TLS_KEY_FILE` | required outside `INBOUND_ENV=local` | Offer STARTTLS, TLS 1.2 minimum (startup fails if missing in production, if only one is set, or if the pair does not load) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

## Run and test

```bash
cd services-go/inbound-mail-service
go vet ./... && go test ./...
INBOUND_ENV=local APPLICATION_SERVICE_INTERNAL_URL=http://localhost:8084 JOBOCATE_INBOUND_TOKEN=jobocate-inbound-dev-token \
  go run ./cmd/inbound-mail-service
# Send a test reply (swaks): swaks --server localhost:2525 --to s-<token>@reply.<domain> --from you@example.com
```

Local compose: `docker compose -f infra/docker/docker-compose.yml --profile mail up mailpit inbound-mail-service`.

## Known advisories (govulncheck)

The module stays on the repository's Go 1.23 directive. go-smtp is v0.25.1 (fixes GO-2026-7029,
BDAT memory). The newest x/net (v0.43.0) and x/text (v0.28.0) that build with go 1.23 still carry
GO-2026-7051, GO-2026-5970 and GO-2026-5026; their fixes need go 1.25. `internal/domain` guards
the only reachable path (IDNA): invalid UTF-8, labels over 63 characters and names over 253 are
refused before conversion, and an `xn--` label that decodes to plain ASCII is refused before and
after. Built with a Go 1.23 toolchain, the binary also carries the Go 1.23 standard library's
advisories (govulncheck v1.1.4 under go1.23.12 lists them, mostly net/http and crypto/x509).
Moving the module and builder image to a supported Go release clears all of these.

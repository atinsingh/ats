# Agency mail domains: runbook (IATS-273)

Insyght sends a submittal from the agency's own reply subdomain and receives the client's replies
there, with no mailbox connector. This page is for whoever runs Insyght and for the agency's IT.

## How mail flows

- **Out:** application-service builds the message, DKIM-signs it with the agency's key (`d=<domain>`),
  and hands the exact bytes to notification-service, which relays them through the configured SMTP
  relay (`JOBOCATE_SMTP_*`). From is `<recruiter>@reply.<domain>`; Reply-To is
  `s-<token>@reply.<domain>`; the envelope sender is `bounces@reply.<domain>`. The recruiter gets a
  no-reply copy (no Reply-To, From `no-reply@reply.<domain>`, which refuses mail) with a link back to
  Insyght.
- **In:** `reply.<domain>` has its MX at Insyght (`JOBOCATE_MAIL_INBOUND_HOST`), where
  inbound-mail-service accepts mail only for `s-<token>@`, a recruiter's address, `decisions@`
  (forwarding inbox) and `bounces@`, on VERIFIED domains. Everything else is refused at RCPT. It never
  relays, offers no AUTH and sends no bounces of its own.
- The agency's root MX is not touched.

## DNS the agency publishes

Settings > Sending domain shows the exact values. For `acme.co.uk`:

| Purpose | Type | Name | Value |
|---|---|---|---|
| Replies | MX | `reply.acme.co.uk` | `10 <JOBOCATE_MAIL_INBOUND_HOST>` |
| SPF | TXT | `reply.acme.co.uk` | `v=spf1 <JOBOCATE_MAIL_SPF> -all` |
| DKIM | TXT | `insyghtYYYYMM._domainkey.acme.co.uk` | `v=DKIM1; k=rsa; p=<key>` (split into 255-character strings if the DNS host needs it) |
| DMARC | TXT | `_dmarc.acme.co.uk` | any `v=DMARC1` record; we suggest `p=quarantine; adkim=r; aspf=r` |

Then press **Verify**. All four must check out before anything can be sent. A domain can be verified
for one firm only, and the platform's own domains are refused.

## Delivery and retries

A send writes its record and the signed message to `mail_outbox` in one transaction; the relay is
called only after it commits, and each preview approval sends once. A relay failure is retried with
backoff (up to 8 attempts), then marked FAILED on the message. Delivered bytes are deleted. Every
VERIFIED domain is checked against DNS again each night; one that fails is demoted and stops sending.

## Capture audit export

`GET /api/v1/mail/decisions/export.csv`: one row per decision, with columns `submittal_id`, `sent_at`,
`decision`, `channel`, `received_at`, `captured_at`, `captured_before_next_queue` and `wrong_match`.
`decision` is INTERVIEW, PASS (as `PASS:<reason>`), QUESTION or OFFER. `channel` is `thread_reply`,
`from_reply`, `forwarded`, `phone`, `link` or `other`; client updates recorded on the submittal and
Bullhorn sync are `other`.

## Tokens

inbound-mail-service holds only `JOBOCATE_INBOUND_TOKEN`, which opens the two inbound routes and
nothing else. Never give it the full internal token.

## Port 25

Run inbound-mail-service behind a TCP load balancer that forwards public port 25 to `SMTP_ADDR`
(`:2525`). Most clouds block outbound 25 by default but allow inbound; check the security group and
any provider block. Set `SMTP_HOSTNAME` to the MX host name and give it a matching PTR record. Turn on
STARTTLS with a certificate for that name (`INBOUND_TLS_CERT_FILE`, `INBOUND_TLS_KEY_FILE`).

## Warm-up of the reply subdomain

A new subdomain has no sending reputation, and gateways such as Mimecast flag newly observed domains.
Before gate 0, for two to three weeks:

1. Publish the records and verify early.
2. Send low volume first: internal test mail and seed accounts (Microsoft 365 with Defender, Google
   Workspace, a Mimecast or Proofpoint test tenant), then a few real submittals a day, rising over the
   period.
3. Watch DMARC aggregate reports and the relay's bounce and complaint rates. Pause if either rises.
4. Ask client IT to allow `reply.<domain>` where their gateway checks From/Reply-To mismatch.

## Relay configuration

Any SMTP relay works (`JOBOCATE_SMTP_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD`, `_STARTTLS`). Changing
provider is configuration only, plus updating `JOBOCATE_MAIL_SPF` and asking agencies to update their
SPF record before switching. The relay must not rewrite messages (no link tracking or footers), or the
DKIM signature breaks. Locally, `docker compose` runs Mailpit on 1025 (SMTP) and 8025 (web UI); use
`JOBOCATE_SMTP_STARTTLS=OFF` only there.

## Key rotation

- **An agency's DKIM key:** remove the domain and register it again. A new selector
  (`insyghtYYYYMM`) and key are made; the agency publishes the new DKIM record, keeps the old one for a
  week so mail in flight still verifies, then deletes it. Verify again before sending.
- **`JOBOCATE_MAIL_KEY`:** no agency has to register again. Every sealed value carries the id of the
  key that sealed it.
  1. Generate a new key (`openssl rand -base64 32`). Set it as `JOBOCATE_MAIL_KEY` and move the old one
     to `JOBOCATE_MAIL_KEY_PREVIOUS`. Deploy: old values still open, new ones use the new key.
  2. Reseal once: start one instance with `JOBOCATE_MAIL_RESEAL_ON_START=true`, or call
     `POST /internal/v1/inbound-mail/reseal` with the internal token. It reports how many values it
     resealed and how many neither key could open (those are left untouched; investigate before
     going on). Running it twice is harmless.
  3. Remove `JOBOCATE_MAIL_KEY_PREVIOUS` and redeploy. Send approvals in flight (15 minutes) fail
     and are previewed again.

## Inbound abuse limits: the model

1. inbound-mail-service is the MX for `reply.<agency-domain>`; it never relays and offers no AUTH.
2. Global caps: `INBOUND_MAX_CONNECTIONS`, `INBOUND_MAX_CONCURRENT_DATA`, `INBOUND_DATA_BYTE_BUDGET`.
3. Every client is counted at IPv4 /32 and /24 and IPv6 /64, /56 and /48; no level may take more
   than a quarter of a global cap (start-up refuses settings that would).
4. Unknown recipients get 550; after `INBOUND_MAX_FAILED_RCPT_PER_SESSION` in one session the
   connection closes with 421.
5. At `INBOUND_MAX_FAILED_RCPT` failed recipients per network within `INBOUND_FAILED_RCPT_WINDOW`
   (default 50 per 10 minutes, a sliding window of at most 30), every RCPT from that network gets the
   same `450 4.7.1`, with no lookup. Residual risk: valid mail through a relay over the ceiling is
   delayed by up to the window, never lost.
   Watch `rcpt_ceiling_hit` logs and `inbound_rcpt_ceiling_hits_total` on `/metrics`; repeated hits
   from one provider's network mean it needs an override: add `CIDR=limit` to
   `INBOUND_RELAY_CEILING_OVERRIDES` (limit between the default ceiling and 10000, no overlapping
   CIDRs) and restart; only that CIDR gets the higher ceiling.
6. Bodies must arrive within `INBOUND_DATA_DEADLINE`; store failures answer 451 and the sender retries.
7. Each sent message has its own VERP bounce address (`bounces+<id>-<mac>`); only an
   `Action: failed` delivery report to the client email's address marks it bounced (a bounced
   recruiter copy is ignored). Auto-replies and DSN/MDN are never classified as decisions
   (`Precedence: list` is not automatic). Accepted risk: anyone who has seen a message's Return-Path
   (its VERP address) could forge a failed report for it. The impact is low: the email shows
   "Send failed" and is not chased, and the recruiter can send it again.
8. Accepted risk: recruiter reply addresses can be probed at the ceiling rate (they are not
   secret); thread addresses carry 160-bit random tokens.

## Real client addresses behind a load balancer

Rate limits and logs need the client's own address. Either use a load balancer that preserves the
source IP (for example a network load balancer in pass-through mode), or enable the PROXY protocol
(v1 or v2, through go-proxyproto) on the balancer and set `INBOUND_TRUSTED_PROXY_CIDRS` to the balancer's addresses. With it
set, a balancer connection without a valid header is closed, and a PROXY header from anywhere else is
refused. Every limit and its environment variable is in the service README.

## Privacy and the data processing note

- Message bodies, subjects, names, addresses and quoted sentences are purged after 90 days
  (`JOBOCATE_MAIL_RETENTION_DAYS`) by a nightly job; routing, dates and the decision stay for the
  capture audit. The AI proposals, which hold the body, are deleted with them, with their outbox rows.
- Erasing a candidate deletes their threads, every message and logged call on their submittals, and
  the proposals read from them, with their outbox rows.
- Attachments on replies are never stored: only their names, types and sizes.
- A reply's text is never put in an event. The AI worker fetches it from a tenant-scoped internal
  API while the proposal is pending (V40 cleared any older outbox rows). Kafka retention on
  `jobocate.ai.artifact.events` should still be set to 7 days or less: events written before V40
  carried the text, and purge and erasure delete outbox rows but cannot reach copies already on a
  broker.
- Erasure also removes unmatched mail (forwarding and review inboxes) that names the person: their
  address in a header or the text, or their full name (folded as on initials-only shortlists) in the
  text, subject, sender name or an attachment name. candidate-service sends only salted fingerprints
  of the name and address in `candidate.erased` (HMAC with `JOBOCATE_ERASURE_KEY`), never the
  values, and clears them from its outbox row once published. Set retention on
  `jobocate.candidate.events` to 7 days or less. A weak name (one word, or under six letters) never
  deletes on its own: such mail is flagged for review unless the address matches. Mail on other
  people's threads that names the person is redacted and flagged for review.
- For the DPA: Insyght processes client contacts' email addresses and message text as processor for
  the agency, to deliver submittals and record decisions. Sub-processors are the SMTP relay and the AI
  model provider used for proposals (see the AI worker's model routing). Each proposal is reviewed by
  a person before anything changes; no candidate is contacted, advanced or rejected by AI.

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
- **`JOBOCATE_MAIL_KEY`:** there is no re-encryption yet. Rotating it makes stored DKIM keys and thread
  tokens unreadable: every agency must register again, and replies to old threads land in the review
  list. Plan it as a maintenance window.

## Privacy and the data processing note

- Message bodies, subjects, names, addresses and quoted sentences are purged after 90 days
  (`JOBOCATE_MAIL_RETENTION_DAYS`) by a nightly job; routing, dates and the decision stay for the
  capture audit. The AI proposals, which hold the body, are deleted with them.
- Erasing a candidate deletes their threads, every message and logged call on their submittals, and
  the proposals read from them. Mail that never matched a submittal (forwarding or review inbox) is
  not linked to a person; it is purged on the 90-day schedule.
- Attachments on replies are never stored: only their names, types and sizes.
- For the DPA: Insyght processes client contacts' email addresses and message text as processor for
  the agency, to deliver submittals and record decisions. Sub-processors are the SMTP relay and the AI
  model provider used for proposals (see the AI worker's model routing). Each proposal is reviewed by
  a person before anything changes; no candidate is contacted, advanced or rejected by AI.

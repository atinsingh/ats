-- IATS-273: a client reply's text must not sit in the outbox (or reach Kafka). New events for
-- CLIENT_REPLY_DECISION carry no inputs; this clears any written before that change. The worker
-- fetches the text through a tenant-scoped internal API instead.
UPDATE application_event_outbox
   SET payload = payload - 'inputs'
 WHERE payload ->> 'kind' = 'CLIENT_REPLY_DECISION' AND payload ? 'inputs';

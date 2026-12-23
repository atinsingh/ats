package com.jobocate.application.mail;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * IATS-273: delivers signed mail from {@code mail_outbox}. A send writes its record and the signed
 * bytes in one transaction; only after that commits is the relay called, so a failed commit never
 * leaves mail sent with no record. Each row is delivered under a {@code SKIP LOCKED} row lock and
 * marked sent in the same transaction, so two workers never send it twice; a relay failure is retried
 * with backoff, then marked failed. The bytes are deleted once the relay accepts them.
 */
@Component
public class MailDelivery {

    private static final Logger log = LoggerFactory.getLogger(MailDelivery.class);
    static final int MAX_ATTEMPTS = 8;

    private final NamedParameterJdbcTemplate jdbc;
    private final MailRelay relay;
    private final TransactionTemplate tx;

    public MailDelivery(NamedParameterJdbcTemplate jdbc, MailRelay relay, PlatformTransactionManager txm) {
        this.jdbc = jdbc;
        this.relay = relay;
        this.tx = new TransactionTemplate(txm);
        this.tx.setPropagationBehavior(TransactionTemplate.PROPAGATION_REQUIRES_NEW);
    }

    /** Queues signed bytes for a recorded message; they go out after the current transaction commits. */
    UUID queue(UUID tenant, UUID messageRow, String envelopeFrom, List<String> recipients, byte[] signed, boolean copy) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO mail_outbox (id, tenant_id, mail_message_id, envelope_from, recipients, raw, is_copy)
                VALUES (:id, :t, :m, :f, :r, :raw, :copy)
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("m", messageRow).addValue("f", envelopeFrom)
                        .addValue("r", String.join(",", recipients)).addValue("raw", signed).addValue("copy", copy));
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    deliver(id);
                }
            });
        }
        return id;
    }

    /** Fails every pending row of a tenant whose domain was removed or demoted, and drops the bytes. */
    void failPending(UUID tenant, String reason) {
        List<UUID> ids = jdbc.queryForList(
                "SELECT id FROM mail_outbox WHERE tenant_id = :t AND sent_at IS NULL AND failed_at IS NULL FOR UPDATE",
                new MapSqlParameterSource("t", tenant), UUID.class);
        for (UUID id : ids) {
            jdbc.update("UPDATE mail_messages SET delivery_status = 'FAILED' WHERE route = 'OUTBOUND' AND id ="
                    + " (SELECT mail_message_id FROM mail_outbox WHERE id = :id AND NOT is_copy)", new MapSqlParameterSource("id", id));
            fail(new MapSqlParameterSource("id", id), reason);
        }
    }

    private void fail(MapSqlParameterSource q, String reason) {
        jdbc.update("UPDATE mail_outbox SET failed_at = now(), raw = NULL, last_error = :e WHERE id = :id", q.addValue("e", reason));
        if (q.hasValue("m") && q.getValue("m") != null) {
            jdbc.update("UPDATE mail_messages SET delivery_status = 'FAILED' WHERE id = :m AND route = 'OUTBOUND'", q);
        }
    }

    /** Every due row, oldest first. */
    @Scheduled(fixedDelayString = "${jobocate.mail.delivery-delay-ms:30000}")
    public void deliverDue() {
        for (UUID id : jdbc.queryForList(
                "SELECT id FROM mail_outbox WHERE sent_at IS NULL AND failed_at IS NULL AND next_attempt_at <= now()"
                        + " ORDER BY next_attempt_at LIMIT 100", Map.of(), UUID.class)) {
            deliver(id);
        }
    }

    /** Delivers one row if it is still due; returns true when the relay accepted it now. */
    public boolean deliver(UUID id) {
        Boolean sent = tx.execute(status -> {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    """
                    SELECT o.id, o.mail_message_id, o.envelope_from, o.recipients, o.raw, o.attempts, o.is_copy,
                           (SELECT d.reply_subdomain FROM agency_mail_domains d
                             WHERE d.tenant_id = o.tenant_id AND d.status = 'VERIFIED') AS reply_host,
                           (SELECT mm.erasure_review FROM mail_messages mm WHERE mm.id = o.mail_message_id) AS held
                      FROM mail_outbox o
                     WHERE o.id = :id AND o.sent_at IS NULL AND o.failed_at IS NULL FOR UPDATE OF o SKIP LOCKED
                    """, new MapSqlParameterSource("id", id));
            if (rows.isEmpty()) return false;
            Map<String, Object> r = rows.get(0);
            // Only the client's message drives the delivery state; the recruiter's copy is tracked on its row only.
            MapSqlParameterSource q = new MapSqlParameterSource("id", id)
                    .addValue("m", Boolean.TRUE.equals(r.get("is_copy")) ? null : r.get("mail_message_id"));
            if (Boolean.TRUE.equals(r.get("held"))) {
                // An erasure review is open on this message: wait for a person to resolve it.
                jdbc.update("UPDATE mail_outbox SET next_attempt_at = now() + interval '1 hour' WHERE id = :id", q);
                return false;
            }
            String envelope = (String) r.get("envelope_from");
            String host = (String) r.get("reply_host");
            if (host == null || !envelope.endsWith("@" + host)) {
                // The domain was removed or demoted, or changed, after this was queued: never send it.
                fail(q, "domain not verified");
                return false;
            }
            try {
                relay.send((String) r.get("envelope_from"), Arrays.asList(((String) r.get("recipients")).split(",")),
                        (byte[]) r.get("raw"), id.toString());
                jdbc.update("UPDATE mail_outbox SET sent_at = now(), raw = NULL, last_error = NULL WHERE id = :id", q);
                jdbc.update("UPDATE mail_messages SET delivery_status = 'SENT' WHERE id = :m AND delivery_status IS DISTINCT FROM 'SENT'"
                        + " AND route = 'OUTBOUND'", q);
                return true;
            } catch (RuntimeException e) {
                int attempts = ((Number) r.get("attempts")).intValue() + 1;
                boolean give = attempts >= MAX_ATTEMPTS;
                Duration wait = Duration.ofSeconds(Math.min(3600, 30L << Math.min(attempts, 7)));
                jdbc.update(
                        """
                        UPDATE mail_outbox SET attempts = :a, last_error = :e, next_attempt_at = :n,
                               failed_at = CASE WHEN :give THEN now() ELSE NULL END
                         WHERE id = :id
                        """,
                        q.addValue("a", attempts).addValue("e", e.getClass().getSimpleName())
                                .addValue("n", Timestamp.from(Instant.now().plus(wait))).addValue("give", give));
                if (give) {
                    jdbc.update("UPDATE mail_messages SET delivery_status = 'FAILED' WHERE id = :m AND route = 'OUTBOUND'", q);
                }
                log.warn("mail delivery attempt {} failed outbox={} giveUp={}", attempts, id, give);
                return false;
            }
        });
        return Boolean.TRUE.equals(sent);
    }
}

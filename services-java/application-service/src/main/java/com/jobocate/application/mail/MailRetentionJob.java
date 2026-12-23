package com.jobocate.application.mail;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * IATS-273 privacy: message bodies, subjects, names, addresses (the thread's client address too), quoted
 * sentences and undelivered signed copies of sent and received mail are purged after 90 days (JOBOCATE_MAIL_RETENTION_DAYS). Routing, timing and the
 * decision metadata stay for the capture audit. The AI proposals, which hold the body as input, go
 * with them. Runs for every tenant; it only ever clears data, never moves it between tenants.
 */
@Component
public class MailRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(MailRetentionJob.class);

    private final NamedParameterJdbcTemplate jdbc;
    private final int days;

    public MailRetentionJob(NamedParameterJdbcTemplate jdbc, @Value("${jobocate.mail.retention-days:90}") int days) {
        this.jdbc = jdbc;
        this.days = Math.max(1, days);
    }

    @Scheduled(cron = "${jobocate.mail.retention-cron:0 30 3 * * *}")
    public void nightly() {
        purge(Instant.now().minus(Duration.ofDays(days)));
    }

    @Transactional
    public int purge(Instant cutoff) {
        MapSqlParameterSource p = new MapSqlParameterSource("c", Timestamp.from(cutoff));
        int messages = jdbc.update(
                """
                UPDATE mail_messages SET body_text = NULL, subject = NULL, from_name = NULL, from_address = NULL,
                       to_addresses = NULL, attachments = NULL, proposal_span = NULL, body_purged_at = now()
                 WHERE at < :c AND body_purged_at IS NULL
                """, p);
        jdbc.update("UPDATE mail_threads SET subject = NULL, client_name = NULL, client_email = NULL"
                + " WHERE last_outbound_at < :c AND (subject IS NOT NULL OR client_email IS NOT NULL)", p);
        // Signed copies that never went out (failed deliveries) hold the body and CV too.
        jdbc.update("UPDATE mail_outbox SET raw = NULL, recipients = '' WHERE created_at < :c AND (raw IS NOT NULL OR recipients <> '')", p);
        jdbc.update("UPDATE submittal_decisions SET note = NULL, previous_note = NULL"
                + " WHERE captured_at < :c AND (note IS NOT NULL OR previous_note IS NOT NULL)", p);
        // Their outbox rows first (older ones may still hold the text from before V40), then the proposals.
        jdbc.update(
                """
                DELETE FROM application_event_outbox WHERE aggregate_type = 'AiArtifact' AND aggregate_id IN
                  (SELECT id FROM ai_artifacts WHERE kind = 'CLIENT_REPLY_DECISION' AND created_at < :c)
                """, p);
        jdbc.update("DELETE FROM ai_artifacts WHERE kind = 'CLIENT_REPLY_DECISION' AND created_at < :c", p);
        if (messages > 0) log.info("mail retention purged {} message bodies older than {}", messages, cutoff);
        return messages;
    }
}

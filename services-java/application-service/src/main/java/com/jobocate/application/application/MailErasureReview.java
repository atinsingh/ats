package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.events.AuditRecorder;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * IATS-273: the queue of mail that erasure could not settle on its own (a name only, a short name, a
 * match on a firm or client address, or too many deletions at once). An admin of the same firm
 * deletes, redacts or dismisses each; every action is audited and clears the flag.
 */
@Service
public class MailErasureReview {

    static final int MAX_TEXT = 200;
    static final int MAX_LIST = 200;

    private final NamedParameterJdbcTemplate jdbc;
    private final AuditRecorder audit;

    public MailErasureReview(NamedParameterJdbcTemplate jdbc, AuditRecorder audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    public record Item(UUID id, String route, String fromAddress, String subject, String bodyText, Instant receivedAt, String reason) {}

    public record Remaining(int count) {}

    @Transactional(readOnly = true)
    public List<Item> list() {
        return jdbc.query(
                """
                SELECT id, route, from_address, subject, body_text, at, erasure_review_reason FROM mail_messages
                 WHERE tenant_id = :t AND erasure_review ORDER BY at DESC LIMIT :n
                """,
                new MapSqlParameterSource("t", TenantContext.requireTenant()).addValue("n", MAX_LIST),
                (rs, n) -> new Item(rs.getObject("id", UUID.class), rs.getString("route"), rs.getString("from_address"),
                        rs.getString("subject"), rs.getString("body_text"), rs.getTimestamp("at").toInstant(),
                        rs.getString("erasure_review_reason")));
    }

    @Transactional(readOnly = true)
    public Remaining count() {
        return new Remaining(count(TenantContext.requireTenant()));
    }

    @Transactional
    public Remaining delete(UUID id, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        String reason = lock(tenant, id);
        dropProposals(tenant, id);
        jdbc.update("DELETE FROM mail_messages WHERE tenant_id = :t AND id = :id", params(tenant, id));
        audit.record(tenant, "mail.erasure_review.delete", "mail_message", id, Map.<String, Object>of("reason", String.valueOf(reason), "actor", String.valueOf(actor)));
        return new Remaining(count(tenant));
    }

    /**
     * With {@code text}: every exact occurrence of it in the body, subject, sender name and attachment
     * names becomes "[removed]". Without: those fields are cleared. Either way the proposal read from
     * the mail goes and any stored outbound bytes are cleared, with a pending send cancelled.
     */
    @Transactional
    public Remaining redact(UUID id, String text, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        String reason = lock(tenant, id);
        String t = text == null || text.isBlank() ? null : text.strip();
        if (t != null && (t.length() > MAX_TEXT || t.length() < 2)) {
            throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST,
                    "Give the exact text to remove, 2 to " + MAX_TEXT + " characters");
        }
        MapSqlParameterSource p = params(tenant, id);
        if (t == null) {
            jdbc.update(
                    """
                    UPDATE mail_messages SET body_text = NULL, subject = NULL, from_name = NULL, from_address = NULL,
                           to_addresses = NULL, attachments = NULL,
                           proposal_span = NULL, erasure_review = false, erasure_review_reason = NULL
                     WHERE tenant_id = :t AND id = :id
                    """, p);
            redactThread(tenant, id, null);
        } else {
            jdbc.update(
                    """
                    UPDATE mail_messages SET body_text = replace(body_text, :x, '[removed]'), subject = replace(subject, :x, '[removed]'),
                           from_name = replace(from_name, :x, '[removed]'),
                           to_addresses = regexp_replace(to_addresses, :rx, '[removed]', 'gi'),
                           from_address = CASE WHEN position(lower(:x) IN lower(from_address)) > 0 THEN NULL ELSE from_address END,
                           attachments = CASE WHEN attachments IS NULL THEN NULL
                                              ELSE CAST(replace(attachments::text, :x, '[removed]') AS jsonb) END,
                           proposal_span = NULL, erasure_review = false, erasure_review_reason = NULL
                     WHERE tenant_id = :t AND id = :id
                    """, p.addValue("x", t).addValue("rx", regexQuote(t)));
        }
        redactThread(tenant, id, t);
        dropProposals(tenant, id);
        jdbc.update(
                """
                UPDATE mail_outbox SET raw = NULL,
                       failed_at = CASE WHEN sent_at IS NULL THEN coalesce(failed_at, now()) ELSE failed_at END,
                       last_error = CASE WHEN sent_at IS NULL THEN 'cancelled: candidate erased' ELSE last_error END
                 WHERE tenant_id = :t AND mail_message_id = :id
                """, params(tenant, id));
        audit.record(tenant, "mail.erasure_review.redact", "mail_message", id,
                Map.<String, Object>of("reason", String.valueOf(reason), "exactText", t != null, "actor", String.valueOf(actor)));
        return new Remaining(count(tenant));
    }

    @Transactional
    public Remaining dismiss(UUID id, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        String reason = lock(tenant, id);
        jdbc.update("UPDATE mail_messages SET erasure_review = false, erasure_review_reason = NULL WHERE tenant_id = :t AND id = :id",
                params(tenant, id));
        audit.record(tenant, "mail.erasure_review.dismiss", "mail_message", id, Map.<String, Object>of("reason", String.valueOf(reason), "actor", String.valueOf(actor)));
        return new Remaining(count(tenant));
    }

    /**
     * The message's thread: its subject and contact name lose the text (or, with no text given, the
     * subject and contact name are cleared). The client's address is kept unless the text is in it.
     */
    private void redactThread(UUID tenant, UUID mailId, String text) {
        MapSqlParameterSource p = params(tenant, mailId);
        if (text == null) {
            jdbc.update(
                    """
                    UPDATE mail_threads th SET subject = NULL, client_name = NULL
                      FROM mail_messages m
                     WHERE m.tenant_id = :t AND m.id = :id AND th.tenant_id = :t AND th.id = m.thread_id
                    """, p);
            return;
        }
        jdbc.update(
                """
                UPDATE mail_threads th SET subject = replace(th.subject, :x, '[removed]'),
                       client_name = replace(th.client_name, :x, '[removed]'),
                       client_email = CASE WHEN position(lower(:x) IN lower(th.client_email)) > 0 THEN NULL ELSE th.client_email END
                  FROM mail_messages m
                 WHERE m.tenant_id = :t AND m.id = :id AND th.tenant_id = :t AND th.id = m.thread_id
                """, p.addValue("x", text));
    }

    /** The text as a literal for a Postgres regular expression. */
    static String regexQuote(String s) {
        return s.replaceAll("([\\\\.^$|?*+()\\[\\]{}])", "\\\\$1");
    }

    /** The flagged row of this firm, locked; another firm's or an unflagged one is not found. */
    private String lock(UUID tenant, UUID id) {
        List<String> found = jdbc.queryForList(
                "SELECT coalesce(erasure_review_reason, '') FROM mail_messages WHERE tenant_id = :t AND id = :id AND erasure_review FOR UPDATE",
                params(tenant, id), String.class);
        if (found.isEmpty()) {
            throw new ApplicationException(ApplicationErrorCodes.MAIL_NOT_FOUND, HttpStatus.NOT_FOUND, "Nothing to review here");
        }
        return found.get(0);
    }

    private void dropProposals(UUID tenant, UUID mailId) {
        MapSqlParameterSource m = params(tenant, mailId);
        List<UUID> artifacts = jdbc.queryForList(
                "SELECT id FROM ai_artifacts WHERE tenant_id = :t AND subject_entity_type = 'INBOUND_MAIL' AND subject_entity_id = :id",
                m, UUID.class);
        if (artifacts.isEmpty()) return;
        MapSqlParameterSource a = new MapSqlParameterSource("t", tenant).addValue("a", artifacts);
        jdbc.update("DELETE FROM application_event_outbox WHERE tenant_id = :t AND aggregate_type = 'AiArtifact' AND aggregate_id IN (:a)", a);
        jdbc.update("DELETE FROM ai_artifacts WHERE tenant_id = :t AND id IN (:a)", a);
    }

    private int count(UUID tenant) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = :t AND erasure_review",
                new MapSqlParameterSource("t", tenant), Integer.class);
        return n == null ? 0 : n;
    }

    private static MapSqlParameterSource params(UUID tenant, UUID id) {
        return new MapSqlParameterSource("t", tenant).addValue("id", id);
    }
}

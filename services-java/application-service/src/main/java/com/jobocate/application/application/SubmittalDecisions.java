package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * IATS-273: a client's decision on a submittal, recorded by a person however it arrived (an email
 * reply they confirmed, a call, a forwarded note). It goes through the same code as a shortlist link
 * answer: the submittal's status and note, the "Book the interview" step and the candidate update
 * draft, so next steps, candidate updates and responsiveness keep working. Every decision also
 * leaves one row in {@code submittal_decisions} for the capture audit.
 */
@Service
public class SubmittalDecisions {

    public enum Decision { INTERVIEW, PASS, QUESTION, OFFER }

    public enum Channel { thread_reply, from_reply, forwarded, phone, link, other }

    private final NamedParameterJdbcTemplate jdbc;
    private final SubmittalService submittals;
    private final SubmittalJpaRepository rows;
    private final NextStepService steps;
    private final CandidateUpdateService candidateUpdates;

    public SubmittalDecisions(
            NamedParameterJdbcTemplate jdbc,
            SubmittalService submittals,
            SubmittalJpaRepository rows,
            NextStepService steps,
            CandidateUpdateService candidateUpdates) {
        this.jdbc = jdbc;
        this.submittals = submittals;
        this.rows = rows;
        this.steps = steps;
        this.candidateUpdates = candidateUpdates;
    }

    /**
     * Applies the decision under a row lock on the submittal, so two people (or two replies) cannot
     * leave a step or a draft that disagrees with the status. Returns the audit row's id.
     */
    @Transactional
    public UUID apply(UUID submittalId, Decision decision, PassReason reason, String note, Channel channel,
                      Instant receivedAt, UUID mailMessageId, UUID actor, String queueZone) {
        UUID tenant = TenantContext.requireTenant();
        if (decision == null) throw invalid("Choose Interview, Pass or Question");
        if (reason != null && decision != Decision.PASS) throw invalid("A reason goes only with a pass");
        if (reason == PassReason.FIT && (note == null || note.isBlank())) throw invalid("Write what did not fit");
        if (jdbc.queryForList("SELECT id FROM submittals WHERE tenant_id = :t AND id = :s FOR UPDATE",
                new MapSqlParameterSource("t", tenant).addValue("s", submittalId), UUID.class).isEmpty()) {
            throw new ApplicationException(ApplicationErrorCodes.SUBMITTAL_NOT_FOUND, HttpStatus.NOT_FOUND, "Submittal not found");
        }
        SubmittalEntity current = submittals.get(submittalId);
        SubmittalStatus st = current.getStatus();
        PassReason previousReason = current.getPassReason();
        String previousNote = current.getLatestNote();
        boolean open = st == SubmittalStatus.CLIENT_REVIEWING || st == SubmittalStatus.INTERVIEW || st == SubmittalStatus.OFFER;
        if (!open || (decision == Decision.INTERVIEW && st == SubmittalStatus.OFFER)
                || (decision == Decision.OFFER && st == SubmittalStatus.OFFER)) {
            throw new ApplicationException(ApplicationErrorCodes.SUBMITTAL_INVALID_STATE, HttpStatus.CONFLICT,
                    "This submittal already has a decision (" + st + "). Record any change on the submittal itself.");
        }
        String said = switch (decision) {
            case INTERVIEW -> "Wants to interview";
            case PASS -> "Passed";
            case QUESTION -> ShortlistService.ASKED;
            case OFFER -> "Made an offer";
        } + " (" + words(channel) + ")";
        String text = note == null || note.isBlank() ? said : said + ": " + note.strip();
        if (text.length() > SubmittalService.MAX_NOTE) text = text.substring(0, SubmittalService.MAX_NOTE - 1) + "…";
        SubmittalEntity s = submittals.recordClientUpdate(
                submittalId,
                switch (decision) {
                    case INTERVIEW -> SubmittalStatus.INTERVIEW;
                    case PASS -> SubmittalStatus.CLIENT_PASSED;
                    case QUESTION -> null;
                    case OFFER -> SubmittalStatus.OFFER;
                },
                reason,
                text,
                actor);
        rows.flush();
        return followThrough(tenant, s, decision, reason, note, channel, receivedAt, mailMessageId, actor, queueZone,
                st, previousReason, previousNote);
    }

    /**
     * Any client update a person or a sync records with its own wording (the submittal's client-update
     * route, Bullhorn). The status is written as given; when it is a decision (interview, pass, or a
     * question), it gets the same follow-through, audit row and resolution of open replies as a
     * decision confirmed from mail, so the capture audit and chases see every path.
     */
    @Transactional
    public SubmittalEntity recordUpdate(UUID submittalId, SubmittalStatus next, PassReason reason, String note, Channel channel,
                                        boolean question, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        if (jdbc.queryForList("SELECT id FROM submittals WHERE tenant_id = :t AND id = :s FOR UPDATE",
                new MapSqlParameterSource("t", tenant).addValue("s", submittalId), UUID.class).isEmpty()) {
            throw new ApplicationException(ApplicationErrorCodes.SUBMITTAL_NOT_FOUND, HttpStatus.NOT_FOUND, "Submittal not found");
        }
        SubmittalEntity before = submittals.get(submittalId);
        SubmittalStatus st = before.getStatus();
        PassReason previousReason = before.getPassReason();
        String previousNote = before.getLatestNote();
        SubmittalEntity s = submittals.recordClientUpdate(submittalId, next, reason, note, actor);
        Decision decision = next == SubmittalStatus.INTERVIEW && st != SubmittalStatus.INTERVIEW ? Decision.INTERVIEW
                : next == SubmittalStatus.CLIENT_PASSED && st != SubmittalStatus.CLIENT_PASSED ? Decision.PASS
                : next == SubmittalStatus.OFFER && st != SubmittalStatus.OFFER ? Decision.OFFER
                : question && (next == null || next == SubmittalStatus.CLIENT_REVIEWING) ? Decision.QUESTION
                : null;
        if (decision == null) return s;
        rows.flush();
        followThrough(tenant, s, decision, s.getPassReason(), note, channel, Instant.now(), null, actor, "UTC",
                st, previousReason, previousNote);
        return s;
    }

    /** The booking step, the candidate update draft, the audit row and every open reply resolved. */
    private UUID followThrough(UUID tenant, SubmittalEntity s, Decision decision, PassReason reason, String note, Channel channel,
                               Instant receivedAt, UUID mailMessageId, UUID actor, String queueZone, SubmittalStatus st,
                               PassReason previousReason, String previousNote) {
        UUID submittalId = s.getId();
        UUID owner = s.getOwnerUserId() != null ? s.getOwnerUserId() : actor;
        if (decision == Decision.INTERVIEW && owner != null) {
            steps.fromClientInterview(s.getId(), s.getCandidateProfileId(), owner,
                    ShortlistService.bookingText("The client", null),
                    ShortlistService.nextBusinessDay(LocalDate.now(ZoneOffset.UTC)));
        } else if (decision == Decision.PASS) {
            steps.dropClientInterview(s.getId());
        }
        candidateUpdates.afterClientAnswer(s, switch (decision) {
            case INTERVIEW -> "interviewing";
            case PASS -> "not_progressing";
            case QUESTION -> null;
            case OFFER -> "offer";
        }, actor);
        UUID id = log(tenant, submittalId, decision,
                decision == Decision.PASS ? (reason == null ? PassReason.NOT_SAID : reason) : null,
                channel, receivedAt, mailMessageId, actor, queueZone, note);
        Long version = jdbc.queryForObject("SELECT version FROM submittals WHERE tenant_id = :t AND id = :s",
                new MapSqlParameterSource("t", tenant).addValue("s", submittalId), Long.class);
        jdbc.update("""
                UPDATE submittal_decisions SET previous_status = :ps, previous_pass_reason = :pr, previous_note = :pn,
                       resulting_version = :v
                 WHERE tenant_id = :t AND id = :id
                """, new MapSqlParameterSource("t", tenant).addValue("id", id).addValue("ps", st.name()).addValue("v", version)
                .addValue("pr", previousReason == null ? null : previousReason.name()).addValue("pn", previousNote));
        resolveOpen(tenant, submittalId, actor, id);
        return id;
    }

    /**
     * A decision answers every reply and call still open on the submittal. Each row remembers the
     * decision that closed it, so a wrong-match correction can open them again.
     */
    public void resolveOpen(UUID tenant, UUID submittalId, UUID actor, UUID decisionId) {
        jdbc.update(
                """
                UPDATE mail_messages SET resolution = 'CONFIRMED', resolved_at = now(), resolved_by_user_id = :u,
                       resolved_by_decision_id = :d
                 WHERE tenant_id = :t AND submittal_id = :s AND direction = 'INBOUND' AND resolution IS NULL
                """, new MapSqlParameterSource("t", tenant).addValue("s", submittalId).addValue("u", actor)
                        .addValue("d", decisionId));
    }

    /**
     * IATS-273: a recruiter found a decision matched to the wrong submittal. Under the submittal's lock
     * the decision is claimed atomically (a second correction finds nothing to claim). The submittal is
     * restored only when nothing changed it since: this is its newest live decision and its version is
     * the one the decision left. Only then do the "Book the interview" step and the candidate update
     * draft go. Returns the mail message the decision came from, if any.
     */
    @Transactional
    public Reverted revert(UUID decisionId, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        MapSqlParameterSource q = new MapSqlParameterSource("t", tenant).addValue("id", decisionId).addValue("u", actor);
        UUID submittalId = jdbc.queryForList("SELECT submittal_id FROM submittal_decisions WHERE tenant_id = :t AND id = :id",
                        q, UUID.class).stream().findFirst()
                .orElseThrow(() -> new ApplicationException(ApplicationErrorCodes.MAIL_NOT_FOUND, HttpStatus.NOT_FOUND, "Decision not found"));
        // Lock order everywhere: the submittal first, then decision and mail rows.
        jdbc.queryForList("SELECT id FROM submittals WHERE tenant_id = :t AND id = :s FOR UPDATE",
                new MapSqlParameterSource("t", tenant).addValue("s", submittalId), UUID.class);
        List<Map<String, Object>> claimed = jdbc.queryForList(
                """
                UPDATE submittal_decisions SET wrong_match = true, wrong_match_at = now(), wrong_match_by_user_id = :u
                 WHERE tenant_id = :t AND id = :id AND NOT wrong_match
                RETURNING decision, previous_status, previous_pass_reason, previous_note, resulting_version, mail_message_id,
                          captured_at
                """, q);
        if (claimed.isEmpty()) {
            throw new ApplicationException(ApplicationErrorCodes.SUBMITTAL_INVALID_STATE, HttpStatus.CONFLICT,
                    "This decision is already marked as a wrong match");
        }
        Map<String, Object> d = claimed.get(0);
        Integer newer = jdbc.queryForObject(
                """
                SELECT count(*) FROM submittal_decisions WHERE tenant_id = :t AND submittal_id = :s AND id <> :id
                   AND NOT wrong_match AND captured_at >= :at
                """, new MapSqlParameterSource("t", tenant).addValue("s", submittalId).addValue("id", decisionId)
                        .addValue("at", d.get("captured_at")), Integer.class);
        SubmittalEntity s = submittals.get(submittalId);
        Decision decision = Decision.valueOf((String) d.get("decision"));
        String previous = (String) d.get("previous_status");
        Number version = (Number) d.get("resulting_version");
        boolean unchanged = (newer == null || newer == 0) && previous != null && version != null
                && s.getVersion() != null && s.getVersion() == version.longValue()
                && (decision != Decision.QUESTION || s.getStatus().name().equals(previous));
        if (unchanged) {
            String reason = (String) d.get("previous_pass_reason");
            s.restore(SubmittalStatus.valueOf(previous), reason == null ? null : PassReason.valueOf(reason),
                    (String) d.get("previous_note"), Instant.now());
            s.setUpdatedByUserId(actor);
            rows.flush();
            steps.dropClientInterview(submittalId);
            candidateUpdates.afterClientAnswer(s, null, actor);
            jdbc.update("UPDATE submittal_decisions SET reverted_at = now() WHERE tenant_id = :t AND id = :id", q);
            // The replies and calls this decision closed are open again (its own reply is reopened by the caller).
            jdbc.update(
                    """
                    UPDATE mail_messages SET resolution = NULL, resolved_at = NULL, resolved_by_user_id = NULL,
                           resolved_by_decision_id = NULL
                     WHERE tenant_id = :t AND resolved_by_decision_id = :id
                    """, q);
        }
        return new Reverted((UUID) d.get("mail_message_id"), unchanged);
    }

    /** {@code restored}: false when the submittal had moved on, so only the flag was set. */
    public record Reverted(UUID mailMessageId, boolean restored) {}

    /** An audit row only, for a decision another path already applied (a shortlist link answer). */
    public UUID log(UUID tenant, UUID submittalId, Decision decision, PassReason reason, Channel channel, Instant receivedAt,
                    UUID mailMessageId, UUID actor, String queueZone, String note) {
        UUID id = UUID.randomUUID();
        String n = note == null || note.isBlank() ? null : note.strip();
        if (n != null && n.length() > SubmittalService.MAX_NOTE) n = n.substring(0, SubmittalService.MAX_NOTE);
        jdbc.update(
                """
                INSERT INTO submittal_decisions (id, tenant_id, submittal_id, decision, pass_reason, channel, received_at,
                       queue_zone, mail_message_id, captured_by_user_id, note)
                VALUES (:id, :t, :s, :d, :r, :c, :rec, :z, :m, :u, :n)
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("s", submittalId)
                        .addValue("d", decision.name()).addValue("r", reason == null ? null : reason.name())
                        .addValue("c", channel.name())
                        .addValue("rec", Timestamp.from(receivedAt == null ? Instant.now() : receivedAt))
                        .addValue("z", queueZone == null ? "UTC" : queueZone).addValue("m", mailMessageId)
                        .addValue("u", actor).addValue("n", n));
        return id;
    }

    private static String words(Channel c) {
        return switch (c) {
            case thread_reply, from_reply -> "by email";
            case forwarded -> "forwarded email";
            case phone -> "by phone";
            case link -> "via shortlist link";
            case other -> "recorded by the recruiter";
        };
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}

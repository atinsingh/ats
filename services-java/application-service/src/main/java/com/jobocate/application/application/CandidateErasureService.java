package com.jobocate.application.application;

import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Applies a {@code candidate.erased} event (IATS-212). Applications without a placement are deleted
 * with everything under them. An application with a placement stays, because the firm must keep the
 * placement and its rates for billing and payroll, but every piece of personal text on it is cleared.
 * Every statement is scoped to the event's tenant. Running it twice changes nothing the second time.
 */
@Service
public class CandidateErasureService {

    private static final Logger log = LoggerFactory.getLogger(CandidateErasureService.class);

    private final NamedParameterJdbcTemplate jdbc;

    public CandidateErasureService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Result(int applicationsDeleted, int applicationsKeptForPlacement) {}

    /** IATS-273: salted fingerprints of the person's folded name and email from candidate.erased. */
    public record Fingerprints(String name, int nameWords, String email) {
        static final Fingerprints NONE = new Fingerprints(null, 0, null);
    }

    @Transactional
    public Result erase(UUID tenantId, UUID candidateId) {
        return erase(tenantId, candidateId, Fingerprints.NONE);
    }

    @Transactional
    public Result erase(UUID tenantId, UUID candidateId, Fingerprints fingerprints) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("c", candidateId);
        List<UUID> all = jdbc.queryForList(
                "SELECT id FROM applications WHERE tenant_id = :t AND candidate_profile_id = :c FOR UPDATE", p, UUID.class);
        List<UUID> placed = all.isEmpty() ? List.of() : jdbc.queryForList(
                "SELECT DISTINCT application_id FROM placements WHERE tenant_id = :t AND application_id IN (:a)",
                new MapSqlParameterSource(p.getValues()).addValue("a", all), UUID.class);
        List<UUID> gone = all.stream().filter(id -> !placed.contains(id)).toList();

        // AI drafts written about the person, whichever application they hang off.
        jdbc.update(
                """
                DELETE FROM ai_artifacts WHERE tenant_id = :t
                   AND (subject_entity_type = 'CANDIDATE_PROFILE' AND subject_entity_id = :c)
                """, p);

        if (!all.isEmpty()) {
            MapSqlParameterSource a = new MapSqlParameterSource(p.getValues()).addValue("a", all);
            // Personal history on every application, kept or not.
            for (String sql : List.of(
                    "DELETE FROM interview_feedback WHERE tenant_id = :t AND application_id IN (:a)",
                    // Self-scheduling links (IATS-242) hold the candidate's time zone.
                    """
                    DELETE FROM interview_booking_slots WHERE tenant_id = :t AND link_id IN
                      (SELECT id FROM interview_booking_links WHERE tenant_id = :t AND application_id IN (:a))
                    """,
                    "DELETE FROM interview_booking_links WHERE tenant_id = :t AND application_id IN (:a)",
                    // Who was on each panel (IATS-241) goes with the interview.
                    """
                    DELETE FROM interview_interviewers WHERE tenant_id = :t AND interview_id IN
                      (SELECT id FROM interviews WHERE tenant_id = :t AND application_id IN (:a))
                    """,
                    // Client interviewer links (IATS-243) hang off the interview; their scorecards went above.
                    """
                    DELETE FROM interview_guest_links WHERE tenant_id = :t AND interview_id IN
                      (SELECT id FROM interviews WHERE tenant_id = :t AND application_id IN (:a))
                    """,
                    "DELETE FROM interviews WHERE tenant_id = :t AND application_id IN (:a)",
                    "DELETE FROM application_notes WHERE tenant_id = :t AND application_id IN (:a)",
                    "DELETE FROM application_tags WHERE tenant_id = :t AND application_id IN (:a)",
                    "DELETE FROM application_ratings WHERE tenant_id = :t AND application_id IN (:a)",
                    "DELETE FROM application_timeline_entries WHERE tenant_id = :t AND application_id IN (:a)",
                    "DELETE FROM ai_artifacts WHERE tenant_id = :t AND related_application_id IN (:a)")) {
                jdbc.update(sql, a);
            }
        }

        // A step can name the person or say why they are away, so finished ones go too (IATS-267).
        jdbc.update(
                "DELETE FROM next_steps WHERE tenant_id = :t AND subject_type = 'CANDIDATE' AND subject_id = :person",
                new MapSqlParameterSource("t", tenantId).addValue("person", candidateId));

        // IATS-271: what a client was shown about the person on a shortlist link, and the name kept to
        // mask it (mask_name), go in every case. A placement does not need the shortlist view of them.
        jdbc.update(
                """
                DELETE FROM client_shortlist_items WHERE tenant_id = :t AND submittal_id IN
                    (SELECT id FROM submittals WHERE tenant_id = :t AND candidate_profile_id = :c)
                """, p);

        // IATS-273: threads, every message sent or received about the person, logged calls, and the AI
        // proposals read from those replies. Decision rows keep only ids and dates; their notes go.
        String theirs = "SELECT id FROM submittals WHERE tenant_id = :t AND candidate_profile_id = :c";
        for (String sql : List.of(
                """
                DELETE FROM application_event_outbox WHERE tenant_id = :t AND aggregate_type = 'AiArtifact' AND aggregate_id IN
                  (SELECT a.id FROM ai_artifacts a WHERE a.tenant_id = :t AND a.subject_entity_type = 'INBOUND_MAIL'
                     AND a.subject_entity_id IN (SELECT m.id FROM mail_messages m WHERE m.tenant_id = :t AND (m.submittal_id IN (%1$s)
                     OR m.thread_id IN (SELECT th.id FROM mail_threads th WHERE th.tenant_id = :t AND th.submittal_id IN (%1$s)))))
                """.formatted(theirs),
                """
                DELETE FROM ai_artifacts WHERE tenant_id = :t AND subject_entity_type = 'INBOUND_MAIL' AND subject_entity_id IN
                  (SELECT m.id FROM mail_messages m WHERE m.tenant_id = :t AND (m.submittal_id IN (%1$s)
                     OR m.thread_id IN (SELECT th.id FROM mail_threads th WHERE th.tenant_id = :t AND th.submittal_id IN (%1$s))))
                """.formatted(theirs),
                """
                DELETE FROM mail_messages WHERE tenant_id = :t AND (submittal_id IN (%1$s)
                   OR thread_id IN (SELECT th.id FROM mail_threads th WHERE th.tenant_id = :t AND th.submittal_id IN (%1$s)))
                """.formatted(theirs),
                "DELETE FROM mail_threads WHERE tenant_id = :t AND submittal_id IN (" + theirs + ")",
                "UPDATE submittal_decisions SET note = NULL WHERE tenant_id = :t AND submittal_id IN (" + theirs + ")")) {
            jdbc.update(sql, p);
        }

        if (!gone.isEmpty()) {
            MapSqlParameterSource g = new MapSqlParameterSource(p.getValues()).addValue("a", gone);
            // Background check orders hold no personal text, but they hang off the application (IATS-230).
            // The firm-wide audit log keeps the record that checks were ordered and decided.
            jdbc.update("DELETE FROM background_check_orders WHERE tenant_id = :t AND application_id IN (:a)", g);
            jdbc.update("DELETE FROM offers WHERE tenant_id = :t AND application_id IN (:a)", g);
            jdbc.update("DELETE FROM submittal_decisions WHERE tenant_id = :t AND submittal_id IN"
                    + " (SELECT id FROM submittals WHERE tenant_id = :t AND application_id IN (:a))", g);
            jdbc.update("DELETE FROM submittals WHERE tenant_id = :t AND application_id IN (:a)", g);
            jdbc.update("DELETE FROM applications WHERE tenant_id = :t AND id IN (:a)", g);
        }

        if (!placed.isEmpty()) {
            MapSqlParameterSource k = new MapSqlParameterSource(p.getValues()).addValue("a", placed);
            jdbc.update(
                    """
                    UPDATE applications SET cover_letter_text = NULL, screening_answers = NULL, withdrawal_reason = NULL,
                           resume_id_used = NULL, source_detail = NULL, updated_at = now()
                     WHERE tenant_id = :t AND id IN (:a)
                    """, k);
            jdbc.update(
                    "UPDATE offers SET notes = NULL, declined_reason = NULL, updated_at = now() WHERE tenant_id = :t AND application_id IN (:a)",
                    k);
            jdbc.update(
                    "UPDATE submittals SET latest_note = NULL, pass_reason = NULL, client_availability = NULL, updated_at = now()"
                            + " WHERE tenant_id = :t AND application_id IN (:a)",
                    k);
            // The written assessment is personal text; the decision and its dates stay (IATS-232).
            jdbc.update(
                    "UPDATE background_check_orders SET assessment_note = NULL, updated_at = now() WHERE tenant_id = :t AND application_id IN (:a)",
                    k);
        }

        int unmatched = eraseUnmatchedMail(tenantId, fingerprints == null ? Fingerprints.NONE : fingerprints);

        log.info("candidate erased tenant={} candidate={} applicationsDeleted={} keptForPlacement={} unmatchedMail={}",
                tenantId, candidateId, gone.size(), placed.size(), unmatched);
        return new Result(gone.size(), placed.size());
    }

    private static final java.util.regex.Pattern ADDRESS = java.util.regex.Pattern.compile("[\\w.!#$%&'*+/=?^`{|}~-]+@[\\w-]+(?:\\.[\\w-]+)+");

    /**
     * IATS-273: mail no submittal claimed (forwarding and review inboxes) that names the person: their
     * address in a header or the text, or their full name, folded the same way as the shortlist mask,
     * in the text, subject, sender name or an attachment name. Matched only on fingerprints from the
     * event, in this tenant; the proposals read from that mail and their outbox rows go too.
     */
    int eraseUnmatchedMail(UUID tenantId, Fingerprints fp) {
        if (fp.name() == null && fp.email() == null) return 0;
        List<java.util.Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT id, from_address, from_name, to_addresses, subject, body_text, attachments::text AS attachments
                  FROM mail_messages WHERE tenant_id = :t AND submittal_id IS NULL AND thread_id IS NULL AND route <> 'CALL'
                """, new MapSqlParameterSource("t", tenantId));
        List<UUID> hit = new java.util.ArrayList<>();
        for (java.util.Map<String, Object> r : rows) {
            StringBuilder all = new StringBuilder();
            for (String k : List.of("from_address", "from_name", "to_addresses", "subject", "body_text", "attachments")) {
                Object v = r.get(k);
                if (v != null) all.append(v).append('\n');
            }
            if (names(tenantId, all.toString(), fp)) hit.add((UUID) r.get("id"));
        }
        if (hit.isEmpty()) return 0;
        MapSqlParameterSource m = new MapSqlParameterSource("t", tenantId).addValue("m", hit);
        List<UUID> artifacts = jdbc.queryForList(
                "SELECT id FROM ai_artifacts WHERE tenant_id = :t AND subject_entity_type = 'INBOUND_MAIL' AND subject_entity_id IN (:m)",
                m, UUID.class);
        if (!artifacts.isEmpty()) {
            MapSqlParameterSource a = new MapSqlParameterSource("t", tenantId).addValue("a", artifacts);
            jdbc.update("DELETE FROM application_event_outbox WHERE tenant_id = :t AND aggregate_type = 'AiArtifact' AND aggregate_id IN (:a)", a);
            jdbc.update("DELETE FROM ai_artifacts WHERE tenant_id = :t AND id IN (:a)", a);
        }
        return jdbc.update("DELETE FROM mail_messages WHERE tenant_id = :t AND id IN (:m)", m);
    }

    static boolean names(UUID tenant, String text, Fingerprints fp) {
        if (fp.email() != null) {
            java.util.regex.Matcher a = ADDRESS.matcher(text);
            while (a.find()) {
                if (fp.email().equals(com.jobocate.platform.privacy.NameFold.emailFingerprint(tenant, a.group()))) return true;
            }
        }
        if (fp.name() != null && fp.nameWords() > 0) {
            List<String> words = com.jobocate.platform.privacy.NameFold.words(text);
            for (int i = 0; i + fp.nameWords() <= words.size(); i++) {
                if (fp.name().equals(com.jobocate.platform.privacy.NameFold.wordsFingerprint(tenant, words.subList(i, i + fp.nameWords())))) {
                    return true;
                }
            }
        }
        return false;
    }
}

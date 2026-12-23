package com.jobocate.application.application;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What this service holds on one person in one firm (IATS-232): their part of an access request
 * export, and their latest pipeline activity for the retention list. The tables mirror
 * {@link CandidateErasureService}, so what can be erased can also be exported: since IATS-273 this
 * includes the mail sent and received about their submittals (bodies while retained) and the
 * client decisions recorded on them.
 */
@Service
public class CandidateDataService {

    private final NamedParameterJdbcTemplate jdbc;

    public CandidateDataService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Activity(int openApplications, Instant lastActivityAt) {}

    @Transactional(readOnly = true)
    public String export(UUID tenantId, UUID candidateId) {
        return jdbc.queryForObject(
                """
                WITH a AS (SELECT * FROM applications WHERE tenant_id = :t AND candidate_profile_id = :c),
                     i AS (SELECT * FROM interviews WHERE tenant_id = :t AND application_id IN (SELECT id FROM a)),
                     s AS (SELECT id FROM submittals WHERE tenant_id = :t AND application_id IN (SELECT id FROM a)),
                     th AS (SELECT * FROM mail_threads WHERE tenant_id = :t AND submittal_id IN (SELECT id FROM s))
                SELECT jsonb_build_object(
                  'applications', (SELECT coalesce(jsonb_agg(to_jsonb(x) - 'version'), '[]') FROM a x),
                  'timeline', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM application_timeline_entries x
                                WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'notes', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM application_notes x
                             WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'tags', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM application_tags x
                            WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'ratings', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM application_ratings x
                               WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'interviews', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM i x),
                  'scorecards', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM interview_feedback x
                                  WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'offers', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM offers x
                              WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'submittals', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM submittals x
                                  WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'placements', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM placements x
                                  WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'backgroundChecks', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM background_check_orders x
                                        WHERE x.tenant_id = :t AND x.application_id IN (SELECT id FROM a)),
                  'nextSteps', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM next_steps x
                                 WHERE x.tenant_id = :t AND x.subject_type = 'CANDIDATE' AND x.subject_id = :c),
                  'mailThreads', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                   'id', x.id, 'submittalId', x.submittal_id, 'subject', x.subject, 'clientName', x.client_name,
                                   'clientEmail', x.client_email, 'createdAt', x.created_at, 'lastOutboundAt', x.last_outbound_at)), '[]')
                                   FROM th x),
                  'mailMessages', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                    'id', x.id, 'threadId', x.thread_id, 'submittalId', x.submittal_id, 'direction', x.direction,
                                    'route', x.route, 'at', x.at, 'fromAddress', x.from_address, 'subject', x.subject,
                                    'deliveryStatus', x.delivery_status, 'bodyText', x.body_text) ORDER BY x.at), '[]')
                                    FROM mail_messages x
                                   WHERE x.tenant_id = :t AND (x.submittal_id IN (SELECT id FROM s)
                                          OR (x.submittal_id IS NULL AND x.thread_id IN (SELECT id FROM th)))),
                  'submittalDecisions', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                          'id', x.id, 'submittalId', x.submittal_id, 'decision', x.decision,
                                          'passReason', x.pass_reason, 'channel', x.channel, 'receivedAt', x.received_at,
                                          'capturedAt', x.captured_at, 'note', x.note) ORDER BY x.captured_at), '[]')
                                          FROM submittal_decisions x WHERE x.tenant_id = :t AND x.submittal_id IN (SELECT id FROM s)),
                  'aiDrafts', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM ai_artifacts x
                                WHERE x.tenant_id = :t AND ((x.subject_entity_type = 'CANDIDATE_PROFILE' AND x.subject_entity_id = :c)
                                   OR x.related_application_id IN (SELECT id FROM a)))
                )::text
                """,
                params(tenantId, candidateId),
                String.class);
    }

    /** Open applications and the newest change to any of the person's applications or interviews. */
    @Transactional(readOnly = true)
    public Activity activity(UUID tenantId, UUID candidateId) {
        return jdbc.queryForObject(
                """
                SELECT (SELECT count(*) FROM applications WHERE tenant_id = :t AND candidate_profile_id = :c
                           AND status NOT IN ('HIRED', 'REJECTED', 'WITHDRAWN', 'EXPIRED')) AS open_count,
                       greatest(
                         (SELECT max(updated_at) FROM applications WHERE tenant_id = :t AND candidate_profile_id = :c),
                         (SELECT max(scheduled_end) FROM interviews WHERE tenant_id = :t AND application_id IN
                             (SELECT id FROM applications WHERE tenant_id = :t AND candidate_profile_id = :c))
                       ) AS last_at
                """,
                params(tenantId, candidateId),
                (rs, i) -> {
                    Timestamp last = rs.getTimestamp("last_at");
                    return new Activity(rs.getInt("open_count"), last == null ? null : last.toInstant());
                });
    }

    private static MapSqlParameterSource params(UUID tenantId, UUID candidateId) {
        return new MapSqlParameterSource("t", tenantId).addValue("c", candidateId);
    }
}

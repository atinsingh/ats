package com.jobocate.application.application;

import java.util.Collection;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * IATS-273: the one rule for chases and pauses. A submittal is held (no chase, no reminder, no pause
 * suggestion) while an unresolved reply or logged call for it, or from its client contact's address,
 * is newer than the last thing sent for it, or a decision was recorded since then. Used for
 * submittals and for shortlist links; always within one tenant.
 */
@Component
public class ReplyHolds {

    private final NamedParameterJdbcTemplate jdbc;

    public ReplyHolds(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Set<UUID> waiting(UUID tenant, Collection<UUID> submittalIds) {
        if (tenant == null || submittalIds == null || submittalIds.isEmpty()) return Set.of();
        return new HashSet<>(jdbc.queryForList(
                """
                WITH last_out AS (
                    SELECT s.id,
                           greatest(s.submitted_at,
                                    (SELECT max(t.last_outbound_at) FROM mail_threads t
                                      WHERE t.tenant_id = :t AND t.submittal_id = s.id)) AS at
                      FROM submittals s WHERE s.tenant_id = :t AND s.id IN (:ids))
                SELECT l.id FROM last_out l
                 WHERE EXISTS (
                        SELECT 1 FROM mail_messages m
                         WHERE m.tenant_id = :t AND m.direction = 'INBOUND' AND m.resolution IS NULL
                           AND (m.submittal_id = l.id
                                OR (m.submittal_id IS NULL AND m.from_address IN
                                      (SELECT t.client_email FROM mail_threads t WHERE t.tenant_id = :t AND t.submittal_id = l.id)))
                           AND (l.at IS NULL OR m.at > l.at))
                    OR EXISTS (
                        SELECT 1 FROM submittal_decisions d
                         WHERE d.tenant_id = :t AND d.submittal_id = l.id AND NOT d.wrong_match
                           AND (l.at IS NULL OR d.captured_at > l.at))
                """, new MapSqlParameterSource("t", tenant).addValue("ids", submittalIds), UUID.class));
    }
}

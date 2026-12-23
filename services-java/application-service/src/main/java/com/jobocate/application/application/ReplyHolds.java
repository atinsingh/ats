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
 * suggestion) while, newer than the last thing sent for it, there is:
 *
 * <ul>
 *   <li>an unresolved reply or logged call on it;
 *   <li>an unassigned reply from its client contact's address, or an unassigned forwarded reply from
 *       the owning recruiter's own mailbox (their copy address). Unassigned mail counts only when its
 *       sender is authenticated (DMARC pass or an aligned pass), so a spoofed From cannot stop chases;
 *   <li>a decision recorded since then (not one corrected as a wrong match).
 * </ul>
 *
 * Used for submittals and shortlist links; always within one tenant.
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
                    SELECT s.id, s.owner_user_id,
                           greatest(s.submitted_at,
                                    (SELECT max(t.last_outbound_at) FROM mail_threads t
                                      WHERE t.tenant_id = :t AND t.submittal_id = s.id)) AS at
                      FROM submittals s WHERE s.tenant_id = :t AND s.id IN (:ids))
                SELECT l.id FROM last_out l
                 WHERE EXISTS (
                        SELECT 1 FROM mail_messages m
                         WHERE m.tenant_id = :t AND m.direction = 'INBOUND' AND m.resolution IS NULL
                           AND m.submittal_id = l.id
                           AND (l.at IS NULL OR m.at > l.at))
                    OR EXISTS (
                        SELECT 1 FROM mail_messages m
                         WHERE m.tenant_id = :t AND m.direction = 'INBOUND' AND m.resolution IS NULL
                           AND m.submittal_id IS NULL AND m.route <> 'CALL'
                           AND (m.auth ->> 'dmarc' = 'pass' OR (m.auth ->> 'aligned' = 'true'
                                AND (m.auth ->> 'spf' = 'pass' OR m.auth ->> 'dkim' = 'pass')))
                           AND coalesce(m.auth ->> 'dmarc', '') NOT IN ('fail', 'permerror')
                           AND (m.from_address IN (SELECT t.client_email FROM mail_threads t
                                                   WHERE t.tenant_id = :t AND t.submittal_id = l.id)
                                OR (m.route = 'FORWARDING' AND m.from_address IN
                                      (SELECT se.copy_to FROM agency_mail_senders se
                                        WHERE se.tenant_id = :t AND se.user_id = l.owner_user_id)))
                           AND (l.at IS NULL OR m.at > l.at))
                    OR EXISTS (
                        SELECT 1 FROM submittal_decisions d
                         WHERE d.tenant_id = :t AND d.submittal_id = l.id AND NOT d.wrong_match
                           AND (l.at IS NULL OR d.captured_at > l.at))
                """, new MapSqlParameterSource("t", tenant).addValue("ids", submittalIds), UUID.class));
    }
}

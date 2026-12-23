package com.jobocate.application.mail;

import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The capture audit (IATS-273): one CSV row per submittal decision in the caller's firm. A decision
 * counts as captured before the next queue when it was recorded no later than the first daily queue
 * time (JOBOCATE_MAIL_QUEUE_HOUR, 08:00 by default, in the recruiter's time zone) after the client's
 * answer arrived. Wrong matches are flagged by recruiters' corrections. No message text is exported.
 */
@Service
public class DecisionAuditExport {

    static final String HEADER =
            "submittal_id,sent_at,decision,channel,received_at,captured_at,captured_before_next_queue,wrong_match";

    private final NamedParameterJdbcTemplate jdbc;
    private final int queueHour;

    public DecisionAuditExport(NamedParameterJdbcTemplate jdbc, @Value("${jobocate.mail.queue-hour:8}") int queueHour) {
        this.jdbc = jdbc;
        this.queueHour = Math.max(0, Math.min(23, queueHour));
    }

    @Transactional(readOnly = true)
    public String csv() {
        UUID tenant = TenantContext.requireTenant();
        StringBuilder out = new StringBuilder(HEADER).append("\r\n");
        jdbc.query(
                """
                SELECT d.submittal_id, s.submitted_at, d.decision, d.pass_reason, d.channel, d.received_at, d.captured_at,
                       d.queue_zone, d.wrong_match
                  FROM submittal_decisions d
                  JOIN submittals s ON s.id = d.submittal_id AND s.tenant_id = d.tenant_id
                 WHERE d.tenant_id = :t
                 ORDER BY d.captured_at
                """,
                new MapSqlParameterSource("t", tenant),
                rs -> {
                    Instant received = rs.getTimestamp("received_at").toInstant();
                    Instant captured = rs.getTimestamp("captured_at").toInstant();
                    String reason = rs.getString("pass_reason");
                    String decision = rs.getString("decision") + (reason == null ? "" : ":" + reason);
                    out.append(rs.getObject("submittal_id", UUID.class)).append(',')
                            .append(iso(rs.getTimestamp("submitted_at"))).append(',')
                            .append(decision).append(',')
                            .append(rs.getString("channel")).append(',')
                            .append(received).append(',')
                            .append(captured).append(',')
                            .append(!captured.isAfter(nextQueue(received, zone(rs.getString("queue_zone")), queueHour))).append(',')
                            .append(rs.getBoolean("wrong_match"))
                            .append("\r\n");
                });
        return out.toString();
    }

    /** The first daily queue time strictly after {@code received}, in {@code zone}. */
    static Instant nextQueue(Instant received, ZoneId zone, int hour) {
        ZonedDateTime local = received.atZone(zone);
        ZonedDateTime cut = local.toLocalDate().atTime(LocalTime.of(hour, 0)).atZone(zone);
        if (!cut.isAfter(local)) cut = local.toLocalDate().plusDays(1).atTime(LocalTime.of(hour, 0)).atZone(zone);
        return cut.toInstant();
    }

    private static ZoneId zone(String z) {
        try {
            return z == null ? ZoneOffset.UTC : ZoneId.of(z);
        } catch (RuntimeException e) {
            return ZoneOffset.UTC;
        }
    }

    private static String iso(java.sql.Timestamp t) {
        return t == null ? "" : t.toInstant().toString();
    }
}

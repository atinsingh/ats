package com.jobocate.candidate.application;

import java.sql.Timestamp;
import java.time.Instant;
import com.jobocate.candidate.infrastructure.events.AuditRecorder;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Per-firm retention (IATS-203). A person is due when their last activity (profile update, resume
 * received, consent recorded) is older than the firm's rule and they are not on hold. Nothing is
 * purged automatically: a tenant admin reviews the list and purges.
 */
@Service
public class RetentionService {

    public static final int DEFAULT_MONTHS = 24;
    public static final int MIN_MONTHS = 6;
    public static final int MAX_MONTHS = 120;
    public static final int MAX_PURGE_BATCH = 200;

    private static final Logger log = LoggerFactory.getLogger(RetentionService.class);

    private final NamedParameterJdbcTemplate jdbc;
    private final PrivacyService privacy;
    private final AuditRecorder audit;

    public RetentionService(NamedParameterJdbcTemplate jdbc, PrivacyService privacy, AuditRecorder audit) {
        this.audit = audit;
        this.jdbc = jdbc;
        this.privacy = privacy;
    }

    public record RetentionRule(int retentionMonths, boolean isDefault) {}

    public record DueCandidate(UUID candidateProfileId, String fullName, Instant lastActivityAt) {}

    public record PurgeResult(int purged, int stillDue) {}

    @Transactional(readOnly = true)
    public RetentionRule rule(UUID tenantId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT retention_months FROM tenant_privacy_settings WHERE tenant_id = :t", params(tenantId), Integer.class);
        return rows.isEmpty() ? new RetentionRule(DEFAULT_MONTHS, true) : new RetentionRule(rows.getFirst(), false);
    }

    @Transactional
    public RetentionRule setRule(UUID tenantId, UUID userId, Integer months) {
        if (months == null || months < MIN_MONTHS || months > MAX_MONTHS) {
            throw new PrivacyException(
                    PrivacyException.Kind.VALIDATION_FAILED,
                    "retentionMonths must be between " + MIN_MONTHS + " and " + MAX_MONTHS);
        }
        jdbc.update(
                """
                INSERT INTO tenant_privacy_settings (tenant_id, retention_months, updated_at, updated_by_user_id)
                VALUES (:t, :m, now(), :u)
                ON CONFLICT (tenant_id) DO UPDATE
                   SET retention_months = EXCLUDED.retention_months, updated_at = now(),
                       updated_by_user_id = EXCLUDED.updated_by_user_id
                """,
                params(tenantId).addValue("m", months).addValue("u", userId));
        audit.record(tenantId, "retention.rule_changed", "tenant", tenantId, Map.of("retention_months", months));
        return rule(tenantId);
    }

    private ApplicationDataGateway applicationData;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setApplicationData(ApplicationDataGateway applicationData) {
        this.applicationData = applicationData;
    }

    /**
     * People due under the rule. IATS-232: someone with an open application, or application or
     * interview activity since the cutoff, is still in a pipeline and is never due. When that can't
     * be checked, the person is left off the list rather than risk erasing them mid-process.
     */
    @Transactional(readOnly = true)
    public List<DueCandidate> due(UUID tenantId, Instant now, int limit) {
        int max = Math.max(1, Math.min(limit, 500));
        MapSqlParameterSource p = dueParams(tenantId, now);
        Instant cutoff = ((Timestamp) p.getValue("cutoff")).toInstant();
        List<DueCandidate> rows = jdbc.query(
                DUE_SQL + " ORDER BY last_activity_at ASC LIMIT :limit",
                p.addValue("limit", Math.min(max * 2, 1000)),
                (rs, i) -> new DueCandidate(
                        rs.getObject("id", UUID.class),
                        rs.getString("full_name"),
                        rs.getTimestamp("last_activity_at").toInstant()));
        List<DueCandidate> out = new java.util.ArrayList<>();
        for (DueCandidate c : rows) {
            if (out.size() >= max) break;
            if (stillInPipeline(tenantId, c.candidateProfileId(), cutoff)) continue;
            out.add(c);
        }
        return out;
    }

    private boolean stillInPipeline(UUID tenantId, UUID candidateId, Instant cutoff) {
        if (applicationData == null) return true;
        return applicationData.activity(tenantId, candidateId)
                .map(a -> a.openApplications() > 0 || (a.lastActivityAt() != null && !a.lastActivityAt().isBefore(cutoff)))
                .orElse(true);
    }

    @Transactional(readOnly = true)
    public int dueCount(UUID tenantId, Instant now) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM (" + DUE_SQL + ") d", dueParams(tenantId, now), Integer.class);
        return n == null ? 0 : n;
    }

    @Transactional
    public void hold(UUID tenantId, UUID candidateId, Instant until) {
        int n = jdbc.update(
                "UPDATE candidate_profiles SET retention_hold_until = :until WHERE id = :c AND tenant_id = :t AND deleted_at IS NULL",
                params(tenantId).addValue("c", candidateId).addValue("until", until == null ? null : Timestamp.from(until)));
        if (n == 0) {
            throw new PrivacyException(PrivacyException.Kind.CANDIDATE_NOT_FOUND, "candidate not found");
        }
        Map<String, Object> meta = new java.util.HashMap<>();
        meta.put("hold_until", until == null ? null : until.toString());
        audit.record(tenantId, until == null ? "retention.hold_released" : "retention.hold", "candidate", candidateId, meta);
    }

    /** Erases up to {@link #MAX_PURGE_BATCH} due people, leaving a RETENTION request row for each. */
    @Transactional
    public PurgeResult purge(UUID tenantId, UUID userId, Instant now) {
        List<DueCandidate> batch = due(tenantId, now, MAX_PURGE_BATCH);
        for (DueCandidate c : batch) {
            jdbc.update(
                    """
                    INSERT INTO privacy_requests (id, tenant_id, candidate_profile_id, kind, status, received_at, due_at,
                        created_by_user_id)
                    VALUES (:id, :t, :c, 'RETENTION', 'OPEN', :now, :now, :u)
                    """,
                    params(tenantId)
                            .addValue("id", UUID.randomUUID())
                            .addValue("c", c.candidateProfileId())
                            .addValue("now", Timestamp.from(now))
                            .addValue("u", userId));
            privacy.eraseCandidate(tenantId, userId, c.candidateProfileId());
        }
        int left = due(tenantId, now, 500).size();
        audit.record(tenantId, "retention.purge", "tenant", tenantId, Map.of("purged", batch.size(), "still_due", left));
        log.info("retention purge tenant={} purged={} stillDue={}", tenantId, batch.size(), left);
        return new PurgeResult(batch.size(), left);
    }

    private MapSqlParameterSource dueParams(UUID tenantId, Instant now) {
        Instant cutoff = now.atZone(java.time.ZoneOffset.UTC).minusMonths(rule(tenantId).retentionMonths()).toInstant();
        return params(tenantId).addValue("cutoff", Timestamp.from(cutoff)).addValue("now", Timestamp.from(now));
    }

    // Last activity in this firm: profile update, newest resume, newest consent.
    private static final String DUE_SQL =
            """
            SELECT c.id, c.full_name,
                   greatest(c.updated_at,
                            coalesce((SELECT max(coalesce(r.received_at, r.created_at)) FROM resumes r
                                       WHERE r.candidate_profile_id = c.id AND r.tenant_id = :t), c.updated_at),
                            coalesce((SELECT max(k.recorded_at) FROM consent_records k
                                       WHERE k.candidate_profile_id = c.id AND k.tenant_id = :t), c.updated_at)
                   ) AS last_activity_at
              FROM candidate_profiles c
             WHERE c.tenant_id = :t
               AND c.deleted_at IS NULL
               AND (c.retention_hold_until IS NULL OR c.retention_hold_until < :now)
               AND c.updated_at < :cutoff
               AND NOT EXISTS (SELECT 1 FROM resumes r WHERE r.candidate_profile_id = c.id AND r.tenant_id = :t
                                  AND coalesce(r.received_at, r.created_at) >= :cutoff)
               AND NOT EXISTS (SELECT 1 FROM consent_records k WHERE k.candidate_profile_id = c.id AND k.tenant_id = :t
                                  AND k.recorded_at >= :cutoff)
            """;

    private static MapSqlParameterSource params(UUID tenantId) {
        return new MapSqlParameterSource("t", tenantId);
    }
}

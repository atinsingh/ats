package com.jobocate.candidate.application;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Trust worked out when a resume is read (IATS-227), so a copied resume or a shared phone is seen
 * the day it arrives, not only when someone happens to open the person. People at HIGH or MEDIUM
 * wait in a review list until a recruiter marks them seen; a new resume with new signals puts
 * them back. Advice for a person: nobody is rejected, hidden or ranked down.
 */
@Service
public class TrustReviewService {

    private static final Logger log = LoggerFactory.getLogger(TrustReviewService.class);
    static final int LIST_LIMIT = 200;

    private final NamedParameterJdbcTemplate jdbc;
    private final TrustService trust;

    public TrustReviewService(NamedParameterJdbcTemplate jdbc, TrustService trust) {
        this.jdbc = jdbc;
        this.trust = trust;
    }

    public record ReviewItem(
            UUID candidateProfileId, String fullName, String level, List<String> signalCodes, Instant computedAt) {}

    /** Work out and store this person's Trust now. A failure never blocks reading the resume. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void refresh(UUID tenantId, UUID candidateId) {
        try {
            TrustService.TrustReport r = trust.report(tenantId, candidateId);
            String[] codes = r.signals().stream().map(TrustService.Signal::code).distinct().sorted().toArray(String[]::new);
            MapSqlParameterSource p = new MapSqlParameterSource("c", candidateId)
                    .addValue("t", tenantId)
                    .addValue("l", r.level())
                    .addValue("codes", codes)
                    .addValue("now", Timestamp.from(Instant.now()));
            // A recruiter's "seen" stands until the signals change.
            jdbc.update(
                    """
                    INSERT INTO candidate_trust_flags (candidate_profile_id, tenant_id, level, signal_codes, computed_at)
                    VALUES (:c, :t, :l, :codes, :now)
                    ON CONFLICT (candidate_profile_id) DO UPDATE SET
                      level = EXCLUDED.level,
                      computed_at = EXCLUDED.computed_at,
                      reviewed_at = CASE WHEN candidate_trust_flags.signal_codes = EXCLUDED.signal_codes
                                         THEN candidate_trust_flags.reviewed_at END,
                      reviewed_by = CASE WHEN candidate_trust_flags.signal_codes = EXCLUDED.signal_codes
                                         THEN candidate_trust_flags.reviewed_by END,
                      review_outcome = CASE WHEN candidate_trust_flags.signal_codes = EXCLUDED.signal_codes
                                         THEN candidate_trust_flags.review_outcome END,
                      signal_codes = EXCLUDED.signal_codes
                    WHERE candidate_trust_flags.tenant_id = EXCLUDED.tenant_id
                    """,
                    p);
        } catch (RuntimeException e) {
            log.warn("Trust refresh failed for a candidate: {}", e.getClass().getSimpleName());
        }
    }

    /** People at HIGH or MEDIUM not yet marked seen, most serious and newest first. */
    @Transactional(readOnly = true)
    public List<ReviewItem> open(UUID tenantId) {
        return jdbc.query(
                """
                SELECT f.candidate_profile_id, c.full_name, f.level, f.signal_codes, f.computed_at
                  FROM candidate_trust_flags f
                  JOIN candidate_profiles c ON c.id = f.candidate_profile_id AND c.tenant_id = f.tenant_id
                 WHERE f.tenant_id = :t AND f.level IN ('HIGH', 'MEDIUM') AND f.reviewed_at IS NULL
                   AND c.deleted_at IS NULL
                 ORDER BY CASE f.level WHEN 'HIGH' THEN 0 ELSE 1 END, f.computed_at DESC
                 LIMIT :n
                """,
                new MapSqlParameterSource("t", tenantId).addValue("n", LIST_LIMIT),
                (rs, i) -> new ReviewItem(
                        rs.getObject("candidate_profile_id", UUID.class),
                        rs.getString("full_name"),
                        rs.getString("level"),
                        Arrays.asList((String[]) rs.getArray("signal_codes").getArray()),
                        rs.getTimestamp("computed_at").toInstant()));
    }

    /** What the recruiter concluded. A record only: it never rejects, hides or contacts anyone. */
    public enum Outcome { CONCERN, CLEARED }

    /** A recruiter looked at the reasons. Returns false when the person isn't in the caller's firm. */
    @Transactional
    public boolean markSeen(UUID tenantId, UUID candidateId, UUID userId) {
        return markSeen(tenantId, candidateId, userId, null);
    }

    @Transactional
    public boolean markSeen(UUID tenantId, UUID candidateId, UUID userId, Outcome outcome) {
        return jdbc.update(
                "UPDATE candidate_trust_flags SET reviewed_at = now(), reviewed_by = :u, review_outcome = :o "
                        + "WHERE tenant_id = :t AND candidate_profile_id = :c",
                new MapSqlParameterSource("t", tenantId).addValue("c", candidateId).addValue("u", userId)
                        .addValue("o", outcome == null ? null : outcome.name())) > 0;
    }

    /**
     * IATS-236: how the firm's Trust flags turned out, so it can show fraud caught and false alarms
     * in its own data instead of quoting vendor surveys.
     */
    public record Outcomes(int waiting, int concerns, int cleared, int seenWithoutOutcome) {}

    @Transactional(readOnly = true)
    public Outcomes outcomes(UUID tenantId) {
        return jdbc.queryForObject(
                """
                SELECT count(*) FILTER (WHERE f.reviewed_at IS NULL)                                AS waiting,
                       count(*) FILTER (WHERE f.review_outcome = 'CONCERN')                         AS concerns,
                       count(*) FILTER (WHERE f.review_outcome = 'CLEARED')                         AS cleared,
                       count(*) FILTER (WHERE f.reviewed_at IS NOT NULL AND f.review_outcome IS NULL) AS seen
                  FROM candidate_trust_flags f
                  JOIN candidate_profiles c ON c.id = f.candidate_profile_id AND c.tenant_id = f.tenant_id
                 WHERE f.tenant_id = :t AND f.level IN ('HIGH', 'MEDIUM') AND c.deleted_at IS NULL
                """,
                new MapSqlParameterSource("t", tenantId),
                (rs, i) -> new Outcomes(rs.getInt("waiting"), rs.getInt("concerns"), rs.getInt("cleared"), rs.getInt("seen")));
    }
}

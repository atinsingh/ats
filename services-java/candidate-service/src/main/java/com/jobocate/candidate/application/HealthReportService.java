package com.jobocate.candidate.application;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Database Health Report (IATS-208): what the firm's vault holds and what needs attention.
 * Aggregates only, all scoped to the tenant. No names or contact details leave this report.
 */
@Service
public class HealthReportService {

    private final NamedParameterJdbcTemplate jdbc;
    private final RetentionService retention;

    public HealthReportService(NamedParameterJdbcTemplate jdbc, RetentionService retention) {
        this.jdbc = jdbc;
        this.retention = retention;
    }

    public record Size(int people, int resumes, int peopleAddedLast30Days, int resumesReceivedLast30Days,
                       Map<String, Integer> resumesBySource, String summary) {}

    public record Readability(int peopleWithReadableResume, int peopleWithOnlyUnreadable, int peopleWithNoResume,
                              Map<String, Integer> topFailureReasons, String summary) {}

    public record Duplicates(int sameFileUnderSeveralPeople, int samePhoneDifferentNames,
                             int resumesWithHighTrustSignal, String summary) {}

    public record ContactGaps(int peopleWithoutPhone, String summary) {}

    public record Privacy(int peoplePastRetention, int openRequests, int overdueRequests, String summary) {}

    public record HealthReport(Instant generatedAt, Size size, Readability readability, Duplicates duplicates,
                               ContactGaps contactGaps, Privacy privacy) {}

    @Transactional(readOnly = true)
    public HealthReport report(UUID tenantId, Instant now) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId);

        int people = count("SELECT count(*) FROM candidate_profiles WHERE tenant_id = :t AND deleted_at IS NULL", p);
        int resumes = count("SELECT count(*) FROM resumes WHERE tenant_id = :t", p);
        int peopleNew = count(
                "SELECT count(*) FROM candidate_profiles WHERE tenant_id = :t AND deleted_at IS NULL AND created_at >= now() - interval '30 days'", p);
        int resumesNew = count("SELECT count(*) FROM resumes WHERE tenant_id = :t AND received_at >= now() - interval '30 days'", p);
        Map<String, Integer> bySource = counts(
                "SELECT source AS k, count(*) AS n FROM resumes WHERE tenant_id = :t GROUP BY source ORDER BY n DESC", p);
        Size size = new Size(people, resumes, peopleNew, resumesNew, bySource,
                plural(people, "person", "people") + " and " + plural(resumes, "resume", "resumes") + " in your database; "
                        + resumesNew + " received in the last 30 days.");

        int readable = count(
                """
                SELECT count(*) FROM candidate_profiles c WHERE c.tenant_id = :t AND c.deleted_at IS NULL
                   AND EXISTS (SELECT 1 FROM resumes r JOIN resume_parsed_fields f ON f.resume_id = r.id
                                WHERE r.candidate_profile_id = c.id AND r.tenant_id = :t AND coalesce(f.parsed_text, '') <> '')
                """, p);
        int noResume = count(
                """
                SELECT count(*) FROM candidate_profiles c WHERE c.tenant_id = :t AND c.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM resumes r WHERE r.candidate_profile_id = c.id AND r.tenant_id = :t)
                """, p);
        int onlyUnreadable = Math.max(0, people - readable - noResume);
        Map<String, Integer> reasons = counts(
                """
                SELECT coalesce(parser_error, 'Unknown') AS k, count(*) AS n FROM resumes
                 WHERE tenant_id = :t AND parser_status = 'FAILED' GROUP BY 1 ORDER BY n DESC LIMIT 5
                """, p);
        Readability readability = new Readability(readable, onlyUnreadable, noResume, reasons,
                percent(readable, people) + " of people have a resume we can read and rate; "
                        + plural(onlyUnreadable, "has", "have") + " only unreadable files and "
                        + plural(noResume, "has", "have") + " no resume.");

        int sameFile = count(
                """
                SELECT count(*) FROM (SELECT content_sha256 FROM resumes WHERE tenant_id = :t AND content_sha256 IS NOT NULL
                  GROUP BY content_sha256 HAVING count(DISTINCT candidate_profile_id) > 1) d
                """, p);
        int samePhone = count(
                """
                SELECT count(*) FROM (
                  SELECT right(regexp_replace(phone, '\\D', '', 'g'), 10) AS digits FROM candidate_profiles
                   WHERE tenant_id = :t AND deleted_at IS NULL AND length(regexp_replace(coalesce(phone, ''), '\\D', '', 'g')) >= 7
                   GROUP BY 1 HAVING count(DISTINCT lower(full_name)) > 1) d
                """, p);
        int highSignal = count(
                """
                SELECT count(*) FROM resumes r JOIN resume_parsed_fields f ON f.resume_id = r.id
                 WHERE r.tenant_id = :t AND jsonb_typeof(f.structured->'trust_signals') = 'array'
                   AND EXISTS (SELECT 1 FROM jsonb_array_elements(f.structured->'trust_signals') s WHERE s->>'severity' = 'high')
                """, p);
        Duplicates duplicates = new Duplicates(sameFile, samePhone, highSignal,
                "Same resume file under more than one person: " + sameFile + ". Same phone under different names: "
                        + samePhone + ". Resumes with hidden instructions or another high-risk signal: " + highSignal
                        + ". Each is a reason to look, not a verdict.");

        int noPhone = count(
                "SELECT count(*) FROM candidate_profiles WHERE tenant_id = :t AND deleted_at IS NULL AND coalesce(trim(phone), '') = ''", p);
        ContactGaps gaps = new ContactGaps(noPhone, plural(noPhone, "person has", "people have") + " no phone number.");

        int pastRetention = retention.dueCount(tenantId, now);
        int open = count("SELECT count(*) FROM privacy_requests WHERE tenant_id = :t AND status = 'OPEN'", p);
        int overdue = count("SELECT count(*) FROM privacy_requests WHERE tenant_id = :t AND status = 'OPEN' AND due_at < now()", p);
        Privacy privacy = new Privacy(pastRetention, open, overdue,
                plural(pastRetention, "person is", "people are") + " past your retention rule; open privacy requests: " + open + (overdue > 0 ? " (" + overdue + " overdue)." : "."));

        return new HealthReport(now, size, readability, duplicates, gaps, privacy);
    }

    private int count(String sql, MapSqlParameterSource p) {
        Integer n = jdbc.queryForObject(sql, p, Integer.class);
        return n == null ? 0 : n;
    }

    private Map<String, Integer> counts(String sql, MapSqlParameterSource p) {
        Map<String, Integer> out = new LinkedHashMap<>();
        List<Map<String, Object>> rows = jdbc.queryForList(sql, p);
        for (Map<String, Object> r : rows) {
            out.put(String.valueOf(r.get("k")), ((Number) r.get("n")).intValue());
        }
        return out;
    }

    private static String plural(int n, String one, String many) {
        return n + " " + (n == 1 ? one : many);
    }

    private static String percent(int part, int whole) {
        return whole == 0 ? "0%" : Math.round(100.0 * part / whole) + "%";
    }
}

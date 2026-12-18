package com.jobocate.candidate.api;

import com.jobocate.platform.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The text of a candidate's resume for the recruiter review workspace (IATS-257): the resume an
 * application was made with when given, else the person's default or newest resume. Tenant comes
 * from trusted auth; another firm's or an erased person is a 404. Read-only.
 *
 * <p>The text is what the parser read, character for character, so evidence offsets stay stable.
 * A resume the parser could not read says so instead of returning empty text.
 */
@RestController
public class ResumeTextController {

    private final NamedParameterJdbcTemplate jdbc;

    public ResumeTextController(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record ResumeText(
            String resumeId,
            String candidateProfileId,
            String fileName,
            String mimeType,
            String parserStatus,
            String parserError,
            Instant receivedAt,
            Instant parsedAt,
            String text,
            List<String> skills,
            Double totalExperienceYears,
            int otherResumes) {}

    @GetMapping("/api/v1/candidates/{id}/resume")
    public ResumeText resume(@PathVariable("id") UUID candidateId, @RequestParam(value = "resumeId", required = false) UUID resumeId) {
        UUID tenant = TenantContext.requireTenant();
        MapSqlParameterSource p = new MapSqlParameterSource().addValue("tenant", tenant).addValue("cid", candidateId).addValue("rid", resumeId);
        List<ResumeText> rows = jdbc.query(
                """
                SELECT r.id, r.candidate_profile_id, r.original_filename, r.mime_type, r.parser_status, r.parser_error,
                       r.received_at, f.parsed_at, f.parsed_text, f.skills, f.total_experience_years,
                       (SELECT count(*) - 1 FROM resumes r2 WHERE r2.candidate_profile_id = c.id) AS others
                  FROM candidate_profiles c
                  JOIN resumes r ON r.candidate_profile_id = c.id
                  LEFT JOIN resume_parsed_fields f ON f.resume_id = r.id
                 WHERE c.id = :cid AND c.tenant_id = :tenant AND c.deleted_at IS NULL
                   AND (CAST(:rid AS uuid) IS NULL OR r.id = :rid)
                 ORDER BY r.is_default DESC, r.received_at DESC
                 LIMIT 1
                """,
                p,
                (rs, i) -> {
                    java.sql.Array skills = rs.getArray("skills");
                    Timestamp parsed = rs.getTimestamp("parsed_at");
                    double y = rs.getDouble("total_experience_years");
                    Double years = rs.wasNull() ? null : y;
                    return new ResumeText(
                            rs.getString("id"),
                            rs.getString("candidate_profile_id"),
                            rs.getString("original_filename"),
                            rs.getString("mime_type"),
                            rs.getString("parser_status"),
                            rs.getString("parser_error"),
                            rs.getTimestamp("received_at").toInstant(),
                            parsed == null ? null : parsed.toInstant(),
                            rs.getString("parsed_text"),
                            skills == null ? List.of() : List.of((String[]) skills.getArray()),
                            years,
                            Math.max(0, rs.getInt("others")));
                });
        if (rows.isEmpty()) throw new CandidateNotFoundException(candidateId);
        return rows.get(0);
    }

    public record SummaryRequest(List<UUID> ids) {}

    public record CandidateSummary(String id, String fullName, String city, String resumeId, String parserStatus) {}

    /** Names and resume state for a list of people (a review queue). At most 500; unknown ids are skipped. */
    @org.springframework.web.bind.annotation.PostMapping("/api/v1/candidates/summaries")
    public List<CandidateSummary> summaries(@org.springframework.web.bind.annotation.RequestBody SummaryRequest body) {
        UUID tenant = TenantContext.requireTenant();
        List<UUID> ids = body.ids() == null ? List.of() : body.ids().stream().distinct().limit(500).toList();
        if (ids.isEmpty()) return List.of();
        return jdbc.query(
                """
                SELECT DISTINCT ON (c.id) c.id, c.full_name, c.location_city, r.id AS resume_id, r.parser_status
                  FROM candidate_profiles c
                  LEFT JOIN resumes r ON r.candidate_profile_id = c.id
                 WHERE c.tenant_id = :tenant AND c.deleted_at IS NULL AND c.id IN (:ids)
                 ORDER BY c.id, r.is_default DESC, r.received_at DESC
                """,
                new MapSqlParameterSource().addValue("tenant", tenant).addValue("ids", ids),
                (rs, i) -> new CandidateSummary(
                        rs.getString("id"), rs.getString("full_name"), rs.getString("location_city"),
                        rs.getString("resume_id"), rs.getString("parser_status")));
    }
}

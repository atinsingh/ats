package com.jobocate.job.application;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the public apply link needs to know about a job: whose job it is (the tenant) and the
 * fields an applicant may see. Only published, not deleted jobs are open for applications, so a
 * draft or closed job's link stops working. Client names are never included, because staffing
 * firms often keep their client confidential.
 */
@Service
public class ApplyTargetService {

    private final NamedParameterJdbcTemplate jdbc;

    public ApplyTargetService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record ApplyTarget(
            UUID jobId,
            UUID tenantId,
            String title,
            String description,
            String location,
            String employmentType,
            String remotePolicy) {}

    @Transactional(readOnly = true)
    public Optional<ApplyTarget> find(UUID jobId) {
        List<ApplyTarget> rows = jdbc.query(
                """
                SELECT id, tenant_id, title, description,
                       COALESCE(location, NULLIF(CONCAT_WS(', ', location_city, location_region,
                                                          location_country), '')) AS location,
                       employment_type, remote_policy
                  FROM jobs
                 WHERE id = :id AND status = 'PUBLISHED' AND deleted_at IS NULL
                """,
                Map.of("id", jobId),
                (rs, i) -> new ApplyTarget(
                        rs.getObject("id", UUID.class),
                        rs.getObject("tenant_id", UUID.class),
                        rs.getString("title"),
                        rs.getString("description"),
                        rs.getString("location"),
                        rs.getString("employment_type"),
                        rs.getString("remote_policy")));
        return rows.stream().findFirst();
    }
}

package com.jobocate.job.infrastructure.persistence;

import com.jobocate.job.domain.model.Job;
import com.jobocate.job.domain.model.JobStatus;
import com.jobocate.job.domain.ports.JobRepository;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
public class JpaJobRepositoryAdapter implements JobRepository {

    /** Matches job_skills.skill_name. */
    static final int MAX_SKILL_LENGTH = 128;

    private final SpringDataJobRepository delegate;
    private final JdbcTemplate jdbc;

    public JpaJobRepositoryAdapter(SpringDataJobRepository delegate, JdbcTemplate jdbc) {
        this.delegate = delegate;
        this.jdbc = jdbc;
    }

    @Override
    @Transactional
    public Job save(Job job) {
        JobEntity entity =
                delegate
                        .findById(job.id())
                        .map(
                                e -> {
                                    e.applyDomain(job);
                                    return e;
                                })
                        .orElseGet(() -> JobEntity.from(job));
        JobEntity saved = delegate.save(entity);
        List<String> skills = normalizeSkills(job.skills());
        // Skills live in job_skills (V5). Replace the set on every save so edits stick.
        jdbc.update("DELETE FROM job_skills WHERE job_id = ?", saved.getId());
        for (String skill : skills) {
            jdbc.update("INSERT INTO job_skills (job_id, skill_name) VALUES (?, ?)", saved.getId(), skill);
        }
        return saved.toDomain(skills);
    }

    /** Trimmed, at most 128 characters, and each skill once whatever its case. */
    static List<String> normalizeSkills(List<String> skills) {
        if (skills == null) return List.of();
        Map<String, String> unique = new LinkedHashMap<>();
        for (String raw : skills) {
            if (raw == null) continue;
            String t = raw.trim();
            if (t.isEmpty()) continue;
            if (t.length() > MAX_SKILL_LENGTH) t = t.substring(0, MAX_SKILL_LENGTH);
            unique.putIfAbsent(t.toLowerCase(Locale.ROOT), t);
        }
        return List.copyOf(unique.values());
    }

    private List<String> skillsOf(UUID jobId) {
        return jdbc.queryForList(
                "SELECT skill_name FROM job_skills WHERE job_id = ? ORDER BY lower(skill_name), skill_name", String.class, jobId);
    }

    private Map<UUID, List<String>> skillsOf(List<UUID> jobIds) {
        Map<UUID, List<String>> out = new LinkedHashMap<>();
        if (jobIds.isEmpty()) return out;
        jdbc.query(
                "SELECT job_id, skill_name FROM job_skills WHERE job_id = ANY (?) ORDER BY lower(skill_name), skill_name",
                ps -> ps.setArray(1, ps.getConnection().createArrayOf("uuid", jobIds.toArray())),
                rs -> {
                    out.computeIfAbsent(rs.getObject("job_id", UUID.class), k -> new ArrayList<>())
                            .add(rs.getString("skill_name"));
                });
        return out;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Job> findByTenantAndId(UUID tenantId, UUID id) {
        return delegate.findByTenantIdAndId(tenantId, id).map(e -> e.toDomain(skillsOf(e.getId())));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Job> findByTenantAndSlug(UUID tenantId, String slug) {
        return delegate.findByTenantIdAndSlug(tenantId, slug).map(e -> e.toDomain(skillsOf(e.getId())));
    }

    @Override
    @Transactional(readOnly = true)
    public List<Job> searchByTenant(UUID tenantId, JobStatus status, int limit, int offset) {
        int safeLimit = Math.max(1, Math.min(limit, 100));
        PageRequest page = PageRequest.of(Math.max(0, offset) / safeLimit, safeLimit);
        List<JobEntity> rows =
                status == null
                        ? delegate.findByTenantIdOrderByCreatedAtDesc(tenantId, page)
                        : delegate.findByTenantIdAndStatusOrderByCreatedAtDesc(
                                tenantId, status, page);
        Map<UUID, List<String>> skills = skillsOf(rows.stream().map(JobEntity::getId).toList());
        return rows.stream()
                .map(e -> e.toDomain(skills.getOrDefault(e.getId(), List.of())))
                .toList();
    }
}

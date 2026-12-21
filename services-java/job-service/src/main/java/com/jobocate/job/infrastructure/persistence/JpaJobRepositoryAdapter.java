package com.jobocate.job.infrastructure.persistence;

import com.jobocate.job.domain.model.Job;
import com.jobocate.job.domain.model.JobStatus;
import com.jobocate.job.domain.ports.JobRepository;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Subquery;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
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
    public List<Job> searchByTenant(
            UUID tenantId,
            JobStatus status,
            String text,
            boolean matchClient,
            List<UUID> ids,
            int limit,
            int offset) {
        int safeLimit = Math.max(1, Math.min(limit, 100));
        PageRequest page =
                PageRequest.of(
                        Math.max(0, offset) / safeLimit,
                        safeLimit,
                        Sort.by(Sort.Direction.DESC, "createdAt", "id"));
        List<JobEntity> rows =
                delegate.findBy(
                        matching(tenantId, status, text, matchClient, ids),
                        q -> q.slice(page).getContent());
        Map<UUID, List<String>> skills = skillsOf(rows.stream().map(JobEntity::getId).toList());
        return rows.stream()
                .map(e -> e.toDomain(skills.getOrDefault(e.getId(), List.of())))
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public boolean clientExists(UUID tenantId, UUID clientId) {
        return has("SELECT count(*) FROM clients WHERE tenant_id = ? AND id = ?", tenantId, clientId);
    }

    @Override
    @Transactional(readOnly = true)
    public boolean hasRequester(UUID tenantId, UUID jobId) {
        return has(
                "SELECT count(*) FROM job_order_contacts WHERE tenant_id = ? AND job_id = ?",
                tenantId,
                jobId);
    }

    private boolean has(String sql, UUID tenantId, UUID id) {
        return jdbc.queryForObject(sql, Integer.class, tenantId, id) > 0;
    }

    private static Specification<JobEntity> matching(
            UUID tenantId, JobStatus status, String text, boolean matchClient, List<UUID> ids) {
        return (job, query, cb) -> {
            List<Predicate> all = new ArrayList<>();
            all.add(cb.equal(job.get("tenantId"), tenantId));
            if (status != null) all.add(cb.equal(job.get("status"), status));
            if (!ids.isEmpty()) all.add(job.get("id").in(ids));
            String typed = text == null ? "" : text.strip().toLowerCase(Locale.ROOT);
            for (String word : typed.split("[\\s,]+")) {
                if (word.isEmpty()) continue;
                String like = "%" + word.replaceAll("([\\\\%_])", "\\\\$1") + "%";
                Subquery<UUID> client = query.subquery(UUID.class);
                var c = client.from(ClientEntity.class);
                client.select(c.get("id"))
                        .where(
                                cb.equal(c.get("tenantId"), tenantId),
                                cb.equal(c.get("id"), job.get("organizationId")),
                                cb.like(cb.lower(c.get("name")), like, '\\'));
                List<Predicate> any = new ArrayList<>();
                for (String field :
                        List.of("title", "department", "location", "locationCity", "locationRegion"))
                    any.add(cb.like(cb.lower(job.get(field)), like, '\\'));
                if (matchClient) any.add(cb.exists(client));
                all.add(cb.or(any.toArray(Predicate[]::new)));
            }
            return cb.and(all.toArray(Predicate[]::new));
        };
    }
}

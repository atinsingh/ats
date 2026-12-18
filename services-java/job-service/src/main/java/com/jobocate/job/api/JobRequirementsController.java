package com.jobocate.job.api;

import com.jobocate.platform.tenant.TenantContext;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * A job's requirements (IATS-257). Recruiter-side roles only. When a job has none saved, its skills
 * and minimum years are offered as derived requirements, marked {@code derived}, so review works on
 * every existing job.
 */
@RestController
public class JobRequirementsController {

    private static final Pattern KEY = Pattern.compile("[a-z0-9][a-z0-9-]{0,127}");
    private final JdbcTemplate jdbc;

    public JobRequirementsController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Requirement(
            String key, String text, String kind, List<String> terms, String qualifier, Double minYears) {}

    public record Requirements(String jobId, boolean derived, List<Requirement> requirements) {}

    public record PutRequest(List<Requirement> requirements) {}

    @GetMapping("/api/v1/jobs/{id}/requirements")
    public Requirements get(@PathVariable("id") UUID jobId) {
        UUID tenant = TenantContext.requireTenant();
        Map<String, Object> job = job(tenant, jobId);
        List<Requirement> saved = jdbc.query(
                "SELECT req_key, text, kind, terms, qualifier, min_years FROM job_requirements"
                        + " WHERE tenant_id = ? AND job_id = ? ORDER BY position",
                (rs, i) -> {
                    BigDecimal y = rs.getBigDecimal("min_years");
                    return new Requirement(
                            rs.getString("req_key"),
                            rs.getString("text"),
                            rs.getString("kind"),
                            List.of((String[]) rs.getArray("terms").getArray()),
                            rs.getString("qualifier"),
                            y == null ? null : y.doubleValue());
                },
                tenant,
                jobId);
        if (!saved.isEmpty()) return new Requirements(jobId.toString(), false, saved);
        return new Requirements(jobId.toString(), true, derived(jobId, job.get("experience_min_years")));
    }

    @PutMapping("/api/v1/jobs/{id}/requirements")
    @Transactional
    public Requirements put(@PathVariable("id") UUID jobId, @RequestBody PutRequest body) {
        UUID tenant = TenantContext.requireTenant();
        job(tenant, jobId);
        List<Requirement> reqs = body.requirements() == null ? List.of() : body.requirements();
        if (reqs.size() > 40) throw bad("A job has at most 40 requirements.");
        java.util.Set<String> keys = new java.util.HashSet<>();
        for (Requirement r : reqs) {
            if (r.key() == null || !KEY.matcher(r.key()).matches()) throw bad("Requirement keys are lower-case words and dashes.");
            if (!keys.add(r.key())) throw bad("Requirement keys must be unique.");
            if (r.text() == null || r.text().isBlank() || r.text().length() > 500) throw bad("Requirement text is 1 to 500 characters.");
            if (!"ESSENTIAL".equals(r.kind()) && !"PREFERRED".equals(r.kind())) throw bad("Kind is ESSENTIAL or PREFERRED.");
            String q = r.qualifier() == null ? "NONE" : r.qualifier();
            if (!List.of("NONE", "PRODUCTION", "YEARS").contains(q)) throw bad("Qualifier is NONE, PRODUCTION or YEARS.");
        }
        jdbc.update("DELETE FROM job_requirements WHERE tenant_id = ? AND job_id = ?", tenant, jobId);
        int pos = 0;
        for (Requirement r : reqs) {
            List<String> terms = r.terms() == null ? List.of() : r.terms().stream().map(String::strip).filter(t -> !t.isEmpty() && t.length() <= 64).limit(12).toList();
            jdbc.update(
                    "INSERT INTO job_requirements (id, tenant_id, job_id, position, req_key, text, kind, terms, qualifier, min_years)"
                            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    UUID.randomUUID(), tenant, jobId, pos++, r.key(), r.text().strip(), r.kind(),
                    terms.toArray(new String[0]),
                    r.qualifier() == null ? "NONE" : r.qualifier(),
                    r.minYears() == null ? null : BigDecimal.valueOf(r.minYears()));
        }
        return get(jobId);
    }

    private List<Requirement> derived(UUID jobId, Object minYears) {
        List<Requirement> out = new ArrayList<>();
        List<String> skills = jdbc.queryForList(
                "SELECT skill_name FROM job_skills WHERE job_id = ? ORDER BY lower(skill_name)", String.class, jobId);
        if (minYears instanceof Number n && n.doubleValue() > 0) {
            out.add(new Requirement("years", n.intValue() + "+ years of relevant experience", "ESSENTIAL", List.of(), "YEARS", n.doubleValue()));
        }
        for (String s : skills) {
            String key = s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
            if (key.isEmpty()) continue;
            out.add(new Requirement("skill-" + key, "Experience with " + s, "ESSENTIAL", List.of(s), "NONE", null));
        }
        return out;
    }

    private Map<String, Object> job(UUID tenant, UUID jobId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, experience_min_years FROM jobs WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL", jobId, tenant);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found");
        return rows.get(0);
    }

    private static ResponseStatusException bad(String m) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
    }
}

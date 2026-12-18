package com.jobocate.job.api;

import com.jobocate.platform.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * The people at a client and which of them gave each requisition (IATS-259). The contact who gave a
 * job order is its PIC, the client's person in charge. Recruiter-side roles only (SecurityConfig).
 * Every read and write is scoped to the tenant from trusted auth.
 */
@RestController
public class ClientContactsController {

    static final Set<String> ROLES =
            Set.of("HIRING_MANAGER", "PROCUREMENT", "HR", "EXECUTIVE", "MSP", "OTHER");
    private static final Pattern EMAIL = Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
    private static final Pattern PHONE = Pattern.compile("[0-9+()\\-. ]{5,40}");

    private final JdbcTemplate jdbc;

    public ClientContactsController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** A job order this contact gave. */
    public record Requisition(UUID jobId, String title, String status, Instant receivedAt) {}

    public record Contact(
            UUID id,
            UUID clientId,
            String fullName,
            String title,
            String email,
            String phone,
            String role,
            boolean primary,
            boolean active,
            Instant lastContactAt,
            String notes,
            List<Requisition> requisitions) {}

    /** Null fields are left as they are on PATCH. */
    public record ContactRequest(
            String fullName,
            String title,
            String email,
            String phone,
            String role,
            Boolean primary,
            Boolean active,
            Instant lastContactAt,
            String notes) {}

    public record RequestedByRequest(UUID contactId, Instant receivedAt) {}

    public record RequestedBy(UUID jobId, Contact contact, Instant receivedAt) {}

    @GetMapping("/api/v1/clients/{clientId}/contacts")
    public List<Contact> list(@PathVariable("clientId") UUID clientId) {
        UUID tenant = TenantContext.requireTenant();
        requireClient(tenant, clientId);
        return contacts(tenant, clientId, null);
    }

    @PostMapping("/api/v1/clients/{clientId}/contacts")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Contact create(
            @PathVariable("clientId") UUID clientId,
            @RequestBody ContactRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        requireClient(tenant, clientId);
        String name = name(body.fullName());
        String role = body.role() == null ? "HIRING_MANAGER" : role(body.role());
        UUID id = UUID.randomUUID();
        boolean primary = Boolean.TRUE.equals(body.primary());
        if (primary) clearPrimary(tenant, clientId);
        jdbc.update(
                "INSERT INTO client_contacts (id, tenant_id, client_id, full_name, title, email, phone,"
                        + " contact_role, is_primary, active, last_contact_at, notes, created_by_user_id,"
                        + " updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                id, tenant, clientId, name, text(body.title(), 160, "Title"), email(body.email()),
                phone(body.phone()), role, primary, body.active() == null || body.active(),
                ts(body.lastContactAt()), text(body.notes(), 2000, "Notes"), actor, actor);
        return one(tenant, id);
    }

    @PatchMapping("/api/v1/clients/{clientId}/contacts/{id}")
    @Transactional
    public Contact update(
            @PathVariable("clientId") UUID clientId,
            @PathVariable("id") UUID id,
            @RequestBody ContactRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        Contact c = one(tenant, id);
        if (!c.clientId().equals(clientId)) throw notFound("Contact not found");
        if (Boolean.TRUE.equals(body.primary())) clearPrimary(tenant, clientId);
        jdbc.update(
                "UPDATE client_contacts SET full_name = ?, title = ?, email = ?, phone = ?,"
                        + " contact_role = ?, is_primary = ?, active = ?, last_contact_at = ?, notes = ?,"
                        + " updated_by_user_id = ?, updated_at = now() WHERE tenant_id = ? AND id = ?",
                body.fullName() == null ? c.fullName() : name(body.fullName()),
                body.title() == null ? c.title() : text(body.title(), 160, "Title"),
                body.email() == null ? c.email() : email(body.email()),
                body.phone() == null ? c.phone() : phone(body.phone()),
                body.role() == null ? c.role() : role(body.role()),
                body.primary() == null ? c.primary() : body.primary(),
                body.active() == null ? c.active() : body.active(),
                ts(body.lastContactAt() == null ? c.lastContactAt() : body.lastContactAt()),
                body.notes() == null ? c.notes() : text(body.notes(), 2000, "Notes"),
                actor, tenant, id);
        return one(tenant, id);
    }

    @GetMapping("/api/v1/jobs/{jobId}/requested-by")
    public RequestedBy requestedBy(@PathVariable("jobId") UUID jobId) {
        UUID tenant = TenantContext.requireTenant();
        requireJob(tenant, jobId);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT contact_id, received_at FROM job_order_contacts WHERE tenant_id = ? AND job_id = ?",
                tenant, jobId);
        if (rows.isEmpty()) return new RequestedBy(jobId, null, null);
        return new RequestedBy(
                jobId,
                one(tenant, (UUID) rows.get(0).get("contact_id")),
                instant(rows.get(0).get("received_at")));
    }

    /**
     * Records who gave the requisition. The contact must work at the job's client; a job with no
     * client yet takes the contact's client. A null contactId clears it.
     */
    @PutMapping("/api/v1/jobs/{jobId}/requested-by")
    @Transactional
    public RequestedBy setRequestedBy(
            @PathVariable("jobId") UUID jobId,
            @RequestBody RequestedByRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        UUID clientOfJob = requireJob(tenant, jobId);
        if (body.contactId() == null) {
            jdbc.update("DELETE FROM job_order_contacts WHERE tenant_id = ? AND job_id = ?", tenant, jobId);
            return new RequestedBy(jobId, null, null);
        }
        Contact c = one(tenant, body.contactId());
        if (clientOfJob != null && !clientOfJob.equals(c.clientId())) {
            throw bad("That contact works at a different client than this job.");
        }
        if (clientOfJob == null) {
            jdbc.update(
                    "UPDATE jobs SET organization_id = ? WHERE tenant_id = ? AND id = ?",
                    c.clientId(), tenant, jobId);
        }
        Instant received = body.receivedAt() == null ? Instant.now() : body.receivedAt();
        jdbc.update(
                "INSERT INTO job_order_contacts (job_id, tenant_id, contact_id, received_at, set_by_user_id)"
                        + " VALUES (?, ?, ?, ?, ?) ON CONFLICT (job_id) DO UPDATE SET contact_id ="
                        + " EXCLUDED.contact_id, received_at = EXCLUDED.received_at, set_by_user_id ="
                        + " EXCLUDED.set_by_user_id",
                jobId, tenant, c.id(), Timestamp.from(received), actor);
        return requestedBy(jobId);
    }

    // --- helpers ---

    private Contact one(UUID tenant, UUID id) {
        List<Contact> rows = contacts(tenant, null, id);
        if (rows.isEmpty()) throw notFound("Contact not found");
        return rows.get(0);
    }

    private List<Contact> contacts(UUID tenant, UUID clientId, UUID id) {
        StringBuilder sql = new StringBuilder(
                "SELECT id, client_id, full_name, title, email, phone, contact_role, is_primary, active,"
                        + " last_contact_at, notes FROM client_contacts WHERE tenant_id = ?");
        List<Object> args = new ArrayList<>(List.of(tenant));
        if (clientId != null) {
            sql.append(" AND client_id = ?");
            args.add(clientId);
        }
        if (id != null) {
            sql.append(" AND id = ?");
            args.add(id);
        }
        sql.append(" ORDER BY is_primary DESC, active DESC, lower(full_name)");
        Map<UUID, List<Requisition>> reqs = new LinkedHashMap<>();
        jdbc.query(
                "SELECT o.contact_id, j.id, j.title, j.status, o.received_at FROM job_order_contacts o"
                        + " JOIN jobs j ON j.id = o.job_id AND j.tenant_id = o.tenant_id"
                        + " WHERE o.tenant_id = ? AND j.deleted_at IS NULL"
                        + (clientId != null ? " AND j.organization_id = ?" : "")
                        + " ORDER BY o.received_at DESC",
                rs -> {
                    reqs.computeIfAbsent((UUID) rs.getObject(1), k -> new ArrayList<>())
                            .add(new Requisition(
                                    (UUID) rs.getObject(2),
                                    rs.getString(3),
                                    rs.getString(4),
                                    rs.getTimestamp(5).toInstant()));
                },
                clientId != null ? new Object[] {tenant, clientId} : new Object[] {tenant});
        return jdbc.query(
                sql.toString(),
                (rs, i) -> {
                    UUID cid = (UUID) rs.getObject("id");
                    Timestamp last = rs.getTimestamp("last_contact_at");
                    return new Contact(
                            cid,
                            (UUID) rs.getObject("client_id"),
                            rs.getString("full_name"),
                            rs.getString("title"),
                            rs.getString("email"),
                            rs.getString("phone"),
                            rs.getString("contact_role"),
                            rs.getBoolean("is_primary"),
                            rs.getBoolean("active"),
                            last == null ? null : last.toInstant(),
                            rs.getString("notes"),
                            List.copyOf(reqs.getOrDefault(cid, List.of())));
                },
                args.toArray());
    }

    private void clearPrimary(UUID tenant, UUID clientId) {
        jdbc.update(
                "UPDATE client_contacts SET is_primary = false WHERE tenant_id = ? AND client_id = ?",
                tenant, clientId);
    }

    private void requireClient(UUID tenant, UUID clientId) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM clients WHERE tenant_id = ? AND id = ?", Integer.class, tenant, clientId);
        if (n == null || n == 0) throw notFound("Client not found");
    }

    /** The job's client id, which may be null. */
    private UUID requireJob(UUID tenant, UUID jobId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT organization_id FROM jobs WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL",
                jobId, tenant);
        if (rows.isEmpty()) throw notFound("Job not found");
        return (UUID) rows.get(0).get("organization_id");
    }

    static String name(String v) {
        if (v == null || v.isBlank()) throw bad("A contact needs a name.");
        String t = v.strip();
        if (t.length() > 160) throw bad("A name can be at most 160 characters.");
        return t;
    }

    static String role(String v) {
        if (!ROLES.contains(v)) throw bad("Role is one of " + String.join(", ", ROLES.stream().sorted().toList()) + ".");
        return v;
    }

    static String email(String v) {
        if (v == null || v.isBlank()) return null;
        String t = v.strip();
        if (t.length() > 254 || !EMAIL.matcher(t).matches()) throw bad("That email address does not look right.");
        return t;
    }

    static String phone(String v) {
        if (v == null || v.isBlank()) return null;
        String t = v.strip();
        if (!PHONE.matcher(t).matches()) throw bad("A phone number has 5 to 40 digits, spaces or + ( ) - .");
        return t;
    }

    private static String text(String v, int max, String label) {
        if (v == null || v.isBlank()) return null;
        String t = v.strip();
        if (t.length() > max) throw bad(label + " can be at most " + max + " characters.");
        return t;
    }

    private static Timestamp ts(Instant i) {
        return i == null ? null : Timestamp.from(i);
    }

    private static Instant instant(Object o) {
        if (o instanceof Timestamp t) return t.toInstant();
        if (o instanceof java.time.OffsetDateTime d) return d.toInstant();
        return o instanceof Instant i ? i : null;
    }

    private static ResponseStatusException bad(String m) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
    }

    private static ResponseStatusException notFound(String m) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, m);
    }
}

package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.platform.tenant.TenantContext;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * VMS requisitions (IATS-247) from Beeline, SAP Fieldglass and VectorVMS, in one shape. Orders come
 * in by hand or from the VMS (API, webhook or alert email, per program) and are matched on
 * (VMS, program, requisition id), so the same requisition arriving twice updates one row.
 *
 * <p>The program's own rules are checked before a submittal goes out: the VMS rejects a rate above
 * the cap, a submittal past the supplier's limit, and anything after the due date, so Insyght
 * refuses them first and says why.
 */
@Service
public class VmsOrderService {

    public static final Set<String> SYSTEMS = Set.of("BEELINE", "FIELDGLASS", "VECTORVMS");
    /** Orders due within this window are flagged as due soon. */
    public static final Duration DUE_SOON = Duration.ofHours(24);

    private final NamedParameterJdbcTemplate jdbc;

    public VmsOrderService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record UpsertCommand(
            String vms,
            String program,
            String externalId,
            UUID jobId,
            String title,
            BigDecimal billRateMax,
            Integer positions,
            Integer submittalLimit,
            Instant dueAt) {}

    public record Order(
            UUID id,
            String vms,
            String program,
            String externalId,
            UUID jobId,
            String title,
            BigDecimal billRateMax,
            Integer positions,
            Integer submittalLimit,
            Instant dueAt,
            String status,
            int submitted,
            Integer slotsLeft,
            boolean dueSoon,
            boolean pastDue,
            Instant updatedAt) {}

    @Transactional
    public Order upsert(UpsertCommand c) {
        UUID tenant = TenantContext.requireTenant();
        String vms = c.vms() == null ? "" : c.vms().strip().toUpperCase();
        if (!SYSTEMS.contains(vms)) throw invalid("vms must be BEELINE, FIELDGLASS or VECTORVMS");
        String program = text(c.program(), "program", 120);
        String external = text(c.externalId(), "externalId", 80);
        String title = text(c.title(), "title", 200);
        if (c.billRateMax() != null && c.billRateMax().signum() < 0) throw invalid("The rate cap cannot be negative");
        if (c.positions() != null && c.positions() < 1) throw invalid("positions must be at least 1");
        if (c.submittalLimit() != null && c.submittalLimit() < 1) throw invalid("submittalLimit must be at least 1");
        UUID id = jdbc.queryForObject("""
                INSERT INTO vms_orders (id, tenant_id, vms, program, external_id, job_id, title, bill_rate_max,
                                        positions, submittal_limit, due_at)
                VALUES (:id, :t, :vms, :program, :ext, :job, :title, :cap, :positions, :limit, :due)
                ON CONFLICT (tenant_id, vms, program, external_id) DO UPDATE SET
                    job_id = COALESCE(EXCLUDED.job_id, vms_orders.job_id), title = EXCLUDED.title,
                    bill_rate_max = EXCLUDED.bill_rate_max, positions = EXCLUDED.positions,
                    submittal_limit = EXCLUDED.submittal_limit, due_at = EXCLUDED.due_at, updated_at = now()
                RETURNING id
                """, new MapSqlParameterSource()
                .addValue("id", UUID.randomUUID()).addValue("t", tenant).addValue("vms", vms)
                .addValue("program", program).addValue("ext", external).addValue("job", c.jobId())
                .addValue("title", title).addValue("cap", c.billRateMax()).addValue("positions", c.positions())
                .addValue("limit", c.submittalLimit())
                .addValue("due", c.dueAt() == null ? null : Timestamp.from(c.dueAt())), UUID.class);
        return get(id);
    }

    private static final String SELECT = """
            SELECT o.*, (SELECT count(*) FROM submittals s
                         WHERE s.tenant_id = o.tenant_id AND s.job_id = o.job_id AND s.status <> 'WITHDRAWN') AS submitted
            FROM vms_orders o
            """;

    @Transactional(readOnly = true)
    public Order get(UUID id) {
        return jdbc.query(SELECT + " WHERE o.tenant_id = :t AND o.id = :id",
                        new MapSqlParameterSource().addValue("t", TenantContext.requireTenant()).addValue("id", id), this::row)
                .stream().findFirst()
                .orElseThrow(() -> new ApplicationException(ApplicationErrorCodes.VMS_ORDER_NOT_FOUND,
                        HttpStatus.NOT_FOUND, "VMS order not found"));
    }

    /** Open orders due soonest first (no due date last); closed ones only when asked. */
    @Transactional(readOnly = true)
    public List<Order> list(boolean includeClosed, int limit) {
        return jdbc.query(SELECT + """
                 WHERE o.tenant_id = :t AND (:all OR o.status = 'OPEN')
                 ORDER BY (o.status = 'CLOSED'), o.due_at NULLS LAST, o.updated_at DESC
                 LIMIT :limit
                """, new MapSqlParameterSource().addValue("t", TenantContext.requireTenant())
                .addValue("all", includeClosed).addValue("limit", Math.max(1, Math.min(limit, 500))), this::row);
    }

    @Transactional
    public Order close(UUID id) {
        int n = jdbc.update("UPDATE vms_orders SET status = 'CLOSED', updated_at = now() WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource().addValue("t", TenantContext.requireTenant()).addValue("id", id));
        if (n == 0) throw new ApplicationException(ApplicationErrorCodes.VMS_ORDER_NOT_FOUND, HttpStatus.NOT_FOUND, "VMS order not found");
        return get(id);
    }

    /** The VMS order a job is worked under, open or closed (newest first). */
    Optional<Order> forJob(UUID tenant, UUID jobId) {
        return jdbc.query(SELECT + " WHERE o.tenant_id = :t AND o.job_id = :job ORDER BY (o.status = 'CLOSED'), o.updated_at DESC LIMIT 1",
                new MapSqlParameterSource().addValue("t", tenant).addValue("job", jobId), this::row).stream().findFirst();
    }

    /**
     * Refuses a new submittal the VMS would reject. Jobs not linked to a VMS order are not checked.
     * Called by SubmittalService before the submittal is saved.
     */
    void checkNewSubmittal(UUID tenant, UUID jobId, BigDecimal billRate, Instant now) {
        Optional<Order> found = forJob(tenant, jobId);
        if (found.isEmpty()) return;
        Order o = found.get();
        String where = name(o.vms()) + " requisition " + o.externalId();
        if (!"OPEN".equals(o.status())) {
            throw new ApplicationException(ApplicationErrorCodes.VMS_ORDER_CLOSED, HttpStatus.CONFLICT,
                    where + " is closed");
        }
        if (o.dueAt() != null && now.isAfter(o.dueAt())) {
            throw new ApplicationException(ApplicationErrorCodes.VMS_ORDER_CLOSED, HttpStatus.CONFLICT,
                    where + " stopped taking submittals at " + o.dueAt());
        }
        if (o.billRateMax() != null && billRate != null && billRate.compareTo(o.billRateMax()) > 0) {
            throw new ApplicationException(ApplicationErrorCodes.VMS_RATE_ABOVE_CAP, HttpStatus.BAD_REQUEST,
                    "The bill rate " + billRate.toPlainString() + " is above the " + where + " cap of "
                            + o.billRateMax().toPlainString() + "; the VMS would reject it");
        }
        if (o.submittalLimit() != null && o.submitted() >= o.submittalLimit()) {
            throw new ApplicationException(ApplicationErrorCodes.VMS_SUBMITTAL_LIMIT, HttpStatus.CONFLICT,
                    "All " + o.submittalLimit() + " submittals allowed on " + where + " are used");
        }
    }

    static String name(String vms) {
        return switch (vms) {
            case "BEELINE" -> "Beeline";
            case "FIELDGLASS" -> "SAP Fieldglass";
            case "VECTORVMS" -> "VectorVMS";
            default -> vms;
        };
    }

    private Order row(ResultSet rs, int i) throws SQLException {
        Timestamp due = rs.getTimestamp("due_at");
        Instant dueAt = due == null ? null : due.toInstant();
        Instant now = Instant.now();
        boolean open = "OPEN".equals(rs.getString("status"));
        int submitted = rs.getInt("submitted");
        Integer limit = (Integer) rs.getObject("submittal_limit");
        UUID job = rs.getObject("job_id", UUID.class);
        return new Order(
                rs.getObject("id", UUID.class),
                rs.getString("vms"),
                rs.getString("program"),
                rs.getString("external_id"),
                job,
                rs.getString("title"),
                rs.getBigDecimal("bill_rate_max"),
                (Integer) rs.getObject("positions"),
                limit,
                dueAt,
                rs.getString("status"),
                job == null ? 0 : submitted,
                limit == null ? null : Math.max(0, limit - (job == null ? 0 : submitted)),
                open && dueAt != null && !now.isAfter(dueAt) && Duration.between(now, dueAt).compareTo(DUE_SOON) <= 0,
                open && dueAt != null && now.isAfter(dueAt),
                rs.getTimestamp("updated_at").toInstant());
    }

    private static String text(String v, String field, int max) {
        String s = v == null ? "" : v.strip();
        if (s.isEmpty()) throw invalid(field + " is required");
        if (s.length() > max) throw invalid(field + " can be at most " + max + " characters");
        return s;
    }

    private static ApplicationException invalid(String m) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, m);
    }
}

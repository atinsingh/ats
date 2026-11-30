package com.jobocate.admin.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Per-tenant audit log (IATS-216). Rows are only ever inserted; a firm reads only its own rows,
 * and the firm is always the caller's tenant from trusted auth.
 */
@Service
public class AuditLogService {

    public static final int MAX_LIMIT = 200;
    static final Pattern ACTION = Pattern.compile("^[a-z][a-z_]*(\\.[a-z][a-z_]*)+$");
    static final Pattern ENTITY = Pattern.compile("^[a-z][a-z_]*$");

    private final NamedParameterJdbcTemplate jdbc;

    public AuditLogService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** A validated audit event. Metadata is already JSON text of scalars only. */
    public record AuditEvent(UUID eventId, UUID tenantId, UUID actorUserId, String actorRole, String action,
            String entityType, UUID entityId, String requestId, String source, Instant occurredAt,
            String metadataJson) {}

    public record AuditRow(UUID id, String action, String entityType, UUID entityId, UUID actorUserId,
            String actorRole, String source, String requestId, Instant occurredAt, Map<String, Object> metadata) {}

    public record Page(List<AuditRow> events, Instant nextBefore, UUID nextBeforeId) {}

    private static final ObjectMapper JSON = new ObjectMapper();

    @SuppressWarnings("unchecked")
    private static Map<String, Object> metadata(String json) {
        try {
            return json == null ? Map.of() : JSON.readValue(json, Map.class);
        } catch (Exception e) {
            return Map.of();
        }
    }

    public static boolean validAction(String a) {
        return a != null && a.length() <= 64 && ACTION.matcher(a).matches();
    }

    public static boolean validEntityType(String e) {
        return e != null && e.length() <= 64 && ENTITY.matcher(e).matches();
    }

    /** Insert once; a redelivered event with the same id is ignored. Returns true when stored. */
    public boolean record(AuditEvent e) {
        int n = jdbc.update(
                """
                INSERT INTO audit_events (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
                                          request_id, source, metadata, occurred_at)
                VALUES (:id, :t, :actor, :role, :action, :etype, :eid, :req, :src, CAST(:meta AS jsonb), :at)
                ON CONFLICT (id) DO NOTHING
                """,
                new MapSqlParameterSource("id", e.eventId())
                        .addValue("t", e.tenantId())
                        .addValue("actor", e.actorUserId())
                        .addValue("role", e.actorRole())
                        .addValue("action", e.action())
                        .addValue("etype", e.entityType())
                        .addValue("eid", e.entityId())
                        .addValue("req", e.requestId())
                        .addValue("src", e.source())
                        .addValue("meta", e.metadataJson())
                        .addValue("at", Timestamp.from(e.occurredAt())));
        return n == 1;
    }

    /** The caller's firm's events, newest first. {@code before} pages backwards in time. */
    public Page list(UUID tenantId, String action, UUID actor, Instant from, Instant before, UUID beforeId, int limit) {
        int size = Math.max(1, Math.min(limit, MAX_LIMIT));
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("limit", size + 1);
        List<String> where = new ArrayList<>(List.of("tenant_id = :t"));
        if (action != null && !action.isBlank()) {
            // A prefix such as "privacy" matches privacy.erase, privacy.export and so on.
            p.addValue("action", action.trim());
            p.addValue("actionPrefix", action.trim() + ".%");
            where.add("(action = :action OR action LIKE :actionPrefix)");
        }
        if (actor != null) {
            p.addValue("actor", actor);
            where.add("actor_user_id = :actor");
        }
        if (from != null) {
            p.addValue("from", Timestamp.from(from));
            where.add("occurred_at >= :from");
        }
        if (before != null) {
            // Keyset paging on (occurred_at, id) so events sharing a timestamp are never skipped.
            p.addValue("before", Timestamp.from(before));
            p.addValue("beforeId", beforeId == null ? new UUID(-1L, -1L) : beforeId);
            where.add("(occurred_at < :before OR (occurred_at = :before AND id < :beforeId))");
        }
        List<AuditRow> rows = jdbc.query(
                "SELECT id, action, entity_type, entity_id, actor_user_id, actor_role, request_id, occurred_at,"
                        + " source, metadata::text AS meta"
                        + " FROM audit_events WHERE " + String.join(" AND ", where)
                        + " ORDER BY occurred_at DESC, id DESC LIMIT :limit",
                p,
                (rs, i) -> new AuditRow(
                        rs.getObject("id", UUID.class),
                        rs.getString("action"),
                        rs.getString("entity_type"),
                        rs.getObject("entity_id", UUID.class),
                        rs.getObject("actor_user_id", UUID.class),
                        rs.getString("actor_role"),
                        rs.getString("source"),
                        rs.getString("request_id"),
                        rs.getTimestamp("occurred_at").toInstant(),
                        metadata(rs.getString("meta"))));
        if (rows.size() > size) {
            rows = new ArrayList<>(rows.subList(0, size));
            return new Page(rows, rows.getLast().occurredAt(), rows.getLast().id());
        }
        return new Page(rows, null, null);
    }
}

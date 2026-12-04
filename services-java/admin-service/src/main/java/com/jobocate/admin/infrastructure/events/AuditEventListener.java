package com.jobocate.admin.infrastructure.events;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.jobocate.admin.application.AuditLogService;
import com.jobocate.admin.application.AuditLogService.AuditEvent;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Iterator;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/**
 * Stores events from {@code jobocate.audit.events} (IATS-216; schema in shared-contracts
 * {@code schemas/audit-event.schema.json}). Producers write them through their outbox from their own
 * trusted auth. An event that breaks the schema is dropped with a log line naming the reason, never
 * its content. Metadata may only hold short scalar values, so resume text or contact details can't
 * hide in it.
 */
@Component
public class AuditEventListener {

    static final int MAX_METADATA_KEYS = 20;
    static final int MAX_METADATA_STRING = 200;

    private static final Logger log = LoggerFactory.getLogger(AuditEventListener.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    private final AuditLogService audit;

    public AuditEventListener(AuditLogService audit) {
        this.audit = audit;
    }

    @KafkaListener(
            topics = "${jobocate.kafka.audit-events-topic:jobocate.audit.events}",
            groupId = "${jobocate.kafka.audit-group:jobocate-admin-audit}",
            autoStartup = "${jobocate.kafka.audit-autostart:true}")
    public void onMessage(String body) {
        AuditEvent event;
        try {
            event = parse(body);
        } catch (IllegalArgumentException e) {
            log.warn("audit event dropped: {}", e.getMessage());
            return;
        }
        // Exceptions from the database propagate so the container retries; the insert is idempotent.
        audit.record(event);
    }

    static AuditEvent parse(String body) {
        JsonNode root;
        try {
            root = JSON.readTree(body);
        } catch (Exception e) {
            throw new IllegalArgumentException("not JSON");
        }
        if (root == null || !root.isObject()) throw new IllegalArgumentException("not a JSON object");
        UUID id = uuid(root, "event_id", true);
        String action = text(root, "action");
        if (!AuditLogService.validAction(action)) throw new IllegalArgumentException("bad action");
        String entityType = text(root, "entity_type");
        if (!AuditLogService.validEntityType(entityType)) throw new IllegalArgumentException("bad entity_type");
        String source = text(root, "source");
        if (source == null || source.isBlank() || source.length() > 64) throw new IllegalArgumentException("bad source");
        Instant at;
        try {
            at = Instant.parse(text(root, "occurred_at"));
        } catch (NullPointerException | DateTimeParseException e) {
            throw new IllegalArgumentException("bad occurred_at");
        }
        String role = text(root, "actor_role");
        if (role != null && role.length() > 32) throw new IllegalArgumentException("bad actor_role");
        String requestId = text(root, "request_id");
        if (requestId != null && requestId.length() > 128) throw new IllegalArgumentException("bad request_id");
        return new AuditEvent(id, uuid(root, "tenant_id", false), uuid(root, "actor_user_id", false), role, action,
                entityType, uuid(root, "entity_id", false), requestId, source, at, metadata(root.get("metadata")));
    }

    private static String metadata(JsonNode node) {
        if (node == null || node.isNull()) return "{}";
        if (!node.isObject()) throw new IllegalArgumentException("metadata is not an object");
        if (node.size() > MAX_METADATA_KEYS) throw new IllegalArgumentException("metadata has too many keys");
        ObjectNode clean = JSON.createObjectNode();
        Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
        while (fields.hasNext()) {
            Map.Entry<String, JsonNode> f = fields.next();
            JsonNode v = f.getValue();
            if (f.getKey().length() > 64) throw new IllegalArgumentException("metadata key too long");
            if (v.isTextual() && v.asText().length() > MAX_METADATA_STRING) {
                throw new IllegalArgumentException("metadata value too long");
            }
            if (!(v.isTextual() || v.isNumber() || v.isBoolean() || v.isNull())) {
                throw new IllegalArgumentException("metadata values must be short scalars");
            }
            clean.set(f.getKey(), v);
        }
        return clean.toString();
    }

    private static String text(JsonNode root, String field) {
        JsonNode v = root.get(field);
        return v == null || v.isNull() ? null : v.asText();
    }

    private static UUID uuid(JsonNode root, String field, boolean required) {
        String v = text(root, field);
        if (v == null || v.isBlank()) {
            if (required) throw new IllegalArgumentException("missing " + field);
            return null;
        }
        try {
            return UUID.fromString(v);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("bad " + field);
        }
    }
}

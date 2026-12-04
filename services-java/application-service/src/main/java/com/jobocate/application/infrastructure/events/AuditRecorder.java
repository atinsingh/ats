package com.jobocate.application.infrastructure.events;

import com.jobocate.application.infrastructure.persistence.EventOutboxEntity;
import com.jobocate.application.infrastructure.persistence.EventOutboxJpaRepository;
import com.jobocate.platform.observability.RequestLoggingFilter;
import com.jobocate.platform.security.JobocateAuthentication;
import com.jobocate.platform.security.Role;
import com.jobocate.platform.security.UserContext;
import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/**
 * Writes an audit event (schema {@code audit-event.schema.json}; same as candidate-service's, IATS-217)
 * to the outbox in the caller's transaction, so the record exists exactly when the action committed. The actor and role
 * come from trusted auth only. Callers pass IDs, counts and short codes as metadata, never names,
 * contact details or resume text.
 */
@Component
public class AuditRecorder {

    static final String SOURCE = "application-service";

    private final EventOutboxJpaRepository outbox;
    private final String topic;

    public AuditRecorder(
            EventOutboxJpaRepository outbox,
            @Value("${jobocate.kafka.audit-events-topic:jobocate.audit.events}") String topic) {
        this.outbox = outbox;
        this.topic = topic;
    }

    public void record(UUID tenantId, String action, String entityType, UUID entityId, Map<String, Object> metadata) {
        UUID eventId = UUID.randomUUID();
        Instant now = Instant.now();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("event_id", eventId.toString());
        payload.put("tenant_id", tenantId.toString());
        UUID actor = UserContext.currentUserOrNull();
        payload.put("actor_user_id", actor == null ? null : actor.toString());
        payload.put("actor_role", actorRole());
        payload.put("action", action);
        payload.put("entity_type", entityType);
        payload.put("entity_id", entityId == null ? null : entityId.toString());
        payload.put("request_id", MDC.get(RequestLoggingFilter.MDC_REQUEST_ID));
        payload.put("source", SOURCE);
        payload.put("occurred_at", now.toString());
        payload.put("metadata", metadata == null ? Map.of() : new LinkedHashMap<>(metadata));

        EventOutboxEntity row = new EventOutboxEntity();
        row.setId(eventId);
        row.setAggregateType("Audit");
        row.setAggregateId(entityId == null ? eventId : entityId);
        row.setTenantId(tenantId);
        row.setEventType("audit." + action);
        row.setTopic(topic);
        // Keyed by tenant, not by person, so erasing a person never removes the record of the erasure.
        row.setPartitionKey(tenantId.toString());
        row.setPayload(payload);
        row.setHeaders(new HashMap<>());
        row.setCreatedAt(now);
        outbox.save(row);
    }

    /** The caller's most privileged role (roles are declared most privileged first). */
    private static String actorRole() {
        if (SecurityContextHolder.getContext().getAuthentication() instanceof JobocateAuthentication auth) {
            for (Role r : Role.values()) {
                if (auth.hasRole(r)) return r.name();
            }
        }
        return null;
    }
}

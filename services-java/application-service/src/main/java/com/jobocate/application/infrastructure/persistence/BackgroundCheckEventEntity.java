package com.jobocate.application.infrastructure.persistence;

import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** One line of an order's timeline. Detail holds codes and counts only, never personal data. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "background_check_events")
public class BackgroundCheckEventEntity {

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false, updatable = false)
    private UUID tenantId;

    @Column(name = "order_id", nullable = false, updatable = false)
    private UUID orderId;

    @Column(nullable = false, updatable = false, length = 48)
    private String kind;

    @Column(name = "from_status", updatable = false, length = 24)
    private String fromStatus;

    @Column(name = "to_status", updatable = false, length = 24)
    private String toStatus;

    @Column(name = "actor_user_id", updatable = false)
    private UUID actorUserId;

    @Column(name = "occurred_at", nullable = false, updatable = false)
    private Instant occurredAt;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, updatable = false)
    private Map<String, Object> detail = new HashMap<>();

    protected BackgroundCheckEventEntity() {}

    public BackgroundCheckEventEntity(
            UUID tenantId, UUID orderId, String kind, String fromStatus, String toStatus,
            UUID actorUserId, Map<String, Object> detail) {
        this.id = UUID.randomUUID();
        this.tenantId = tenantId;
        this.orderId = orderId;
        this.kind = kind;
        this.fromStatus = fromStatus;
        this.toStatus = toStatus;
        this.actorUserId = actorUserId;
        this.occurredAt = Instant.now();
        this.detail = detail == null ? new HashMap<>() : new HashMap<>(detail);
    }

    public UUID getId() { return id; }
    public UUID getOrderId() { return orderId; }
    public String getKind() { return kind; }
    public String getFromStatus() { return fromStatus; }
    public String getToStatus() { return toStatus; }
    public UUID getActorUserId() { return actorUserId; }
    public Instant getOccurredAt() { return occurredAt; }
    public Map<String, Object> getDetail() { return detail; }
}

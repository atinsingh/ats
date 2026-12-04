package com.jobocate.application.infrastructure.persistence;

import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/** One start time offered on a booking link. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "interview_booking_slots")
public class InterviewBookingSlotEntity {

    @Id private UUID id;

    @Column(name = "link_id", nullable = false)
    private UUID linkId;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "starts_at", nullable = false)
    private Instant startsAt;

    protected InterviewBookingSlotEntity() {}

    public InterviewBookingSlotEntity(UUID id, UUID linkId, UUID tenantId, Instant startsAt) {
        this.id = id;
        this.linkId = linkId;
        this.tenantId = tenantId;
        this.startsAt = startsAt;
    }

    public UUID getLinkId() { return linkId; }
    public Instant getStartsAt() { return startsAt; }
}

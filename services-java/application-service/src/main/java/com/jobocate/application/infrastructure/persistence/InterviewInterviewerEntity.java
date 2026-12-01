package com.jobocate.application.infrastructure.persistence;

import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/** One person on an interview's panel. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "interview_interviewers")
public class InterviewInterviewerEntity {

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "interview_id", nullable = false)
    private UUID interviewId;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected InterviewInterviewerEntity() {}

    public InterviewInterviewerEntity(UUID id, UUID tenantId, UUID interviewId, UUID userId) {
        this.id = id;
        this.tenantId = tenantId;
        this.interviewId = interviewId;
        this.userId = userId;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getInterviewId() { return interviewId; }
    public UUID getUserId() { return userId; }
}

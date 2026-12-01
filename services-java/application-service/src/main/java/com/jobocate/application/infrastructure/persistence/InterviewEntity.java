package com.jobocate.application.infrastructure.persistence;

import com.jobocate.platform.persistence.AuditableEntity;
import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.UUID;

/** A scheduled interview for one application. Tenant-scoped; see InterviewService. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "interviews")
public class InterviewEntity extends AuditableEntity {

    @Id
    private UUID id;

    @NotNull
    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @NotNull
    @Column(name = "application_id", nullable = false)
    private UUID applicationId;

    @NotNull
    @Column(name = "job_id", nullable = false)
    private UUID jobId;

    @NotNull
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private InterviewType type;

    @Column private String location;

    @Column(name = "meeting_url")
    private String meetingUrl;

    @NotNull
    @Column(name = "scheduled_start", nullable = false)
    private Instant scheduledStart;

    @NotNull
    @Column(name = "scheduled_end", nullable = false)
    private Instant scheduledEnd;

    @NotNull
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private InterviewStatus status = InterviewStatus.SCHEDULED;

    @Column(name = "cancellation_reason")
    private String cancellationReason;

    @Column(name = "kit_id")
    private UUID kitId;

    public enum InterviewType {
        PHONE,
        VIDEO,
        ONSITE,
        TECHNICAL,
        PANEL
    }

    public enum InterviewStatus {
        SCHEDULED,
        RESCHEDULED,
        COMPLETED,
        CANCELLED,
        NO_SHOW
    }

    public InterviewEntity() {}

    public InterviewEntity(
            UUID id,
            UUID tenantId,
            UUID applicationId,
            UUID jobId,
            InterviewType type,
            Instant scheduledStart,
            Instant scheduledEnd) {
        this.id = id;
        this.tenantId = tenantId;
        this.applicationId = applicationId;
        this.jobId = jobId;
        this.type = type;
        this.scheduledStart = scheduledStart;
        this.scheduledEnd = scheduledEnd;
    }

    public UUID getId() {
        return id;
    }

    public UUID getTenantId() {
        return tenantId;
    }

    public UUID getApplicationId() {
        return applicationId;
    }

    public UUID getJobId() {
        return jobId;
    }

    public InterviewType getType() {
        return type;
    }

    public String getLocation() {
        return location;
    }

    public void setLocation(String location) {
        this.location = location;
    }

    public String getMeetingUrl() {
        return meetingUrl;
    }

    public void setMeetingUrl(String meetingUrl) {
        this.meetingUrl = meetingUrl;
    }

    public Instant getScheduledStart() {
        return scheduledStart;
    }

    public Instant getScheduledEnd() {
        return scheduledEnd;
    }

    public InterviewStatus getStatus() {
        return status;
    }

    public UUID getKitId() {
        return kitId;
    }

    public void setKitId(UUID kitId) {
        this.kitId = kitId;
    }

    public String getCancellationReason() {
        return cancellationReason;
    }

    public void cancel(String reason) {
        this.status = InterviewStatus.CANCELLED;
        this.cancellationReason = reason;
    }
}

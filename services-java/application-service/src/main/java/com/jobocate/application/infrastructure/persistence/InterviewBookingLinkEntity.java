package com.jobocate.application.infrastructure.persistence;

import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.platform.persistence.AuditableEntity;
import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/** A private link where a candidate books one of the offered interview slots. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "interview_booking_links")
public class InterviewBookingLinkEntity extends AuditableEntity {

    public enum Status { OPEN, BOOKED, DECLINED, WITHDRAWN }

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "application_id", nullable = false)
    private UUID applicationId;

    @Column(name = "job_id", nullable = false)
    private UUID jobId;

    @Column(name = "kit_id")
    private UUID kitId;

    @Enumerated(EnumType.STRING)
    @Column(name = "interview_type", nullable = false, length = 32)
    private InterviewType interviewType;

    @Column(name = "duration_minutes", nullable = false)
    private int durationMinutes;

    @Column private String location;

    @Column(name = "panel_user_ids")
    private String panelUserIds;

    @Column(name = "token_hash", nullable = false, length = 64)
    private String tokenHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private Status status = Status.OPEN;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "interview_id")
    private UUID interviewId;

    @Column(name = "candidate_time_zone", length = 64)
    private String candidateTimeZone;

    @Column(name = "booked_at")
    private Instant bookedAt;

    protected InterviewBookingLinkEntity() {}

    public InterviewBookingLinkEntity(
            UUID id, UUID tenantId, UUID applicationId, UUID jobId, String tokenHash) {
        this.id = id;
        this.tenantId = tenantId;
        this.applicationId = applicationId;
        this.jobId = jobId;
        this.tokenHash = tokenHash;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getApplicationId() { return applicationId; }
    public UUID getJobId() { return jobId; }
    public UUID getKitId() { return kitId; }
    public void setKitId(UUID kitId) { this.kitId = kitId; }
    public InterviewType getInterviewType() { return interviewType; }
    public void setInterviewType(InterviewType t) { this.interviewType = t; }
    public int getDurationMinutes() { return durationMinutes; }
    public void setDurationMinutes(int m) { this.durationMinutes = m; }
    public String getLocation() { return location; }
    public void setLocation(String location) { this.location = location; }
    public String getPanelUserIds() { return panelUserIds; }
    public void setPanelUserIds(String ids) { this.panelUserIds = ids; }
    public String getTokenHash() { return tokenHash; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public Instant getExpiresAt() { return expiresAt; }
    public void setExpiresAt(Instant expiresAt) { this.expiresAt = expiresAt; }
    public UUID getInterviewId() { return interviewId; }
    public void setInterviewId(UUID interviewId) { this.interviewId = interviewId; }
    public String getCandidateTimeZone() { return candidateTimeZone; }
    public void setCandidateTimeZone(String tz) { this.candidateTimeZone = tz; }
    public Instant getBookedAt() { return bookedAt; }
    public void setBookedAt(Instant bookedAt) { this.bookedAt = bookedAt; }
}

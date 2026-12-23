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
import java.math.BigDecimal;
import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

/** A candidate put forward to a client for a job. Tenant-scoped; see SubmittalService. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "submittals")
public class SubmittalEntity extends AuditableEntity {

    public enum SubmittalStatus {
        AWAITING_APPROVAL,
        CLIENT_REVIEWING,
        INTERVIEW,
        OFFER,
        CLIENT_PASSED,
        WITHDRAWN;

        /** Statuses that still count as an open submittal for the application. */
        public static final Set<SubmittalStatus> OPEN =
                EnumSet.of(AWAITING_APPROVAL, CLIENT_REVIEWING, INTERVIEW, OFFER);

        /** Statuses a client reply can set once the submittal is with the client. */
        public static final Set<SubmittalStatus> CLIENT_SET =
                EnumSet.of(CLIENT_REVIEWING, INTERVIEW, OFFER, CLIENT_PASSED);
    }

    /** Why a client passed. NOT_SAID: they gave nothing to act on. */
    public enum PassReason { SKILLS, PAY, LOCATION, TIMING, FIT, NOT_SAID }

    @Id private UUID id;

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
    @Column(name = "candidate_profile_id", nullable = false)
    private UUID candidateProfileId;

    @Column(name = "client_id")
    private UUID clientId;

    @NotNull
    @Column(nullable = false)
    private String channel = "Direct";

    @NotNull
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private SubmittalStatus status = SubmittalStatus.AWAITING_APPROVAL;

    @Column(name = "bill_rate")
    private BigDecimal billRate;

    @Column(name = "pay_rate", precision = 10, scale = 2)
    private BigDecimal payRate;

    @Column(name = "owner_user_id")
    private UUID ownerUserId;

    @Column(name = "approved_by_user_id")
    private UUID approvedByUserId;

    @Column(name = "submitted_at")
    private Instant submittedAt;

    @Column(name = "last_client_activity_at")
    private Instant lastClientActivityAt;

    @Column(name = "latest_note")
    private String latestNote;

    @Enumerated(EnumType.STRING)
    @Column(name = "pass_reason")
    private PassReason passReason;

    /** Set only while the latest change is a client's own answer; every other change clears it. */
    @Column(name = "answered_by_link_id")
    private UUID answeredByLinkId;

    /** IATS-271: the times the client offered when they asked to interview. Kept only while it is an interview. */
    @Column(name = "client_availability")
    private String clientAvailability;

    protected SubmittalEntity() {}

    public SubmittalEntity(
            UUID id, UUID tenantId, UUID applicationId, UUID jobId, UUID candidateProfileId) {
        this.id = id;
        this.tenantId = tenantId;
        this.applicationId = applicationId;
        this.jobId = jobId;
        this.candidateProfileId = candidateProfileId;
    }

    /** A person approved it and sent it to the client themselves. */
    public void approve(UUID personUserId, Instant at) {
        this.status = SubmittalStatus.CLIENT_REVIEWING;
        this.approvedByUserId = personUserId;
        this.submittedAt = at;
        this.latestNote = "Submitted";
        this.answeredByLinkId = null;
    }

    public void recordClientUpdate(SubmittalStatus next, PassReason reason, String note, Instant at) {
        if (next != null) {
            if (next != SubmittalStatus.INTERVIEW) this.clientAvailability = null;
            this.status = next;
            this.passReason = next != SubmittalStatus.CLIENT_PASSED ? null
                    : reason == null ? PassReason.NOT_SAID : reason;
        }
        if (note != null) this.latestNote = note;
        this.lastClientActivityAt = at;
        this.answeredByLinkId = null;
    }

    /** The client answered through a shortlist link. */
    public void recordLinkAnswer(
            UUID linkId, SubmittalStatus next, PassReason reason, String note, Instant at, String availability) {
        recordClientUpdate(next, reason, note, at);
        this.answeredByLinkId = linkId;
        this.clientAvailability = next == SubmittalStatus.INTERVIEW ? availability : null;
    }

    /** What the firm learned later about a pass. */
    public void explainPass(PassReason reason, String note) {
        this.passReason = reason;
        this.answeredByLinkId = null;
        if (note != null) this.latestNote = note;
    }

    /**
     * IATS-273: puts back what the submittal was before a decision a recruiter found matched to the
     * wrong submittal.
     */
    public void restore(SubmittalStatus previous, PassReason previousReason, String previousNote, Instant at) {
        this.status = previous;
        this.passReason = previous == SubmittalStatus.CLIENT_PASSED ? previousReason : null;
        if (previous != SubmittalStatus.INTERVIEW) this.clientAvailability = null;
        this.latestNote = previousNote;
        this.lastClientActivityAt = at;
        this.answeredByLinkId = null;
    }

    public void withdraw(String reason) {
        this.status = SubmittalStatus.WITHDRAWN;
        this.clientAvailability = null;
        this.latestNote = reason != null ? reason : "Withdrawn";
        this.answeredByLinkId = null;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getApplicationId() { return applicationId; }
    public UUID getJobId() { return jobId; }
    public UUID getCandidateProfileId() { return candidateProfileId; }
    public UUID getClientId() { return clientId; }
    public void setClientId(UUID clientId) { this.clientId = clientId; }
    public String getChannel() { return channel; }
    public void setChannel(String channel) { this.channel = channel; }
    public SubmittalStatus getStatus() { return status; }
    public BigDecimal getBillRate() { return billRate; }
    public void setBillRate(BigDecimal billRate) { this.billRate = billRate; }
    public BigDecimal getPayRate() { return payRate; }
    public void setPayRate(BigDecimal payRate) { this.payRate = payRate; }
    public UUID getOwnerUserId() { return ownerUserId; }
    public void setOwnerUserId(UUID ownerUserId) { this.ownerUserId = ownerUserId; }
    public UUID getApprovedByUserId() { return approvedByUserId; }
    public Instant getSubmittedAt() { return submittedAt; }
    public Instant getLastClientActivityAt() { return lastClientActivityAt; }
    public String getLatestNote() { return latestNote; }
    public PassReason getPassReason() { return passReason; }
    public String getClientAvailability() { return clientAvailability; }
}

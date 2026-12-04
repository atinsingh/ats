package com.jobocate.application.infrastructure.persistence;

import com.jobocate.platform.persistence.AuditableEntity;
import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/** A client interviewer's private link to one interview. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "interview_guest_links")
public class InterviewGuestLinkEntity extends AuditableEntity {

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "interview_id", nullable = false)
    private UUID interviewId;

    @Column(name = "guest_name", nullable = false, length = 120)
    private String guestName;

    @Column(name = "guest_organization", length = 120)
    private String guestOrganization;

    @Column(name = "token_hash", nullable = false, length = 64)
    private String tokenHash;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "revoked_at")
    private Instant revokedAt;

    protected InterviewGuestLinkEntity() {}

    public InterviewGuestLinkEntity(
            UUID id, UUID tenantId, UUID interviewId, String guestName, String guestOrganization,
            String tokenHash, Instant expiresAt) {
        this.id = id;
        this.tenantId = tenantId;
        this.interviewId = interviewId;
        this.guestName = guestName;
        this.guestOrganization = guestOrganization;
        this.tokenHash = tokenHash;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getInterviewId() { return interviewId; }
    public String getGuestName() { return guestName; }
    public String getGuestOrganization() { return guestOrganization; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getRevokedAt() { return revokedAt; }
    public void revoke(Instant at) { this.revokedAt = at; }
}

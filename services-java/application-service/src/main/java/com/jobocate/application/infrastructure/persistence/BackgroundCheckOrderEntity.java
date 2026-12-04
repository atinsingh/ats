package com.jobocate.application.infrastructure.persistence;

import com.jobocate.application.domain.backgroundcheck.CheckKind;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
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
import java.util.Arrays;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** A background check ordered through a partner. See V16__background_checks.sql. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "background_check_orders")
public class BackgroundCheckOrderEntity extends AuditableEntity {

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false, updatable = false)
    private UUID tenantId;

    @Column(name = "application_id", nullable = false, updatable = false)
    private UUID applicationId;

    @Column(name = "job_id", nullable = false, updatable = false)
    private UUID jobId;

    @Column(name = "candidate_profile_id", nullable = false, updatable = false)
    private UUID candidateProfileId;

    @Column(nullable = false, updatable = false, length = 32)
    private String provider;

    @Column(name = "provider_case_id", length = 128)
    private String providerCaseId;

    @Column(name = "check_kinds", nullable = false, updatable = false, length = 256)
    private String checkKinds;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private CheckStatus status;

    @Enumerated(EnumType.STRING)
    @Column(length = 24)
    private CheckResult result;

    @Column(name = "disclosure_version", nullable = false, updatable = false, length = 32)
    private String disclosureVersion;

    @Column(name = "failure_code", length = 64)
    private String failureCode;

    @Column(name = "ordered_at", nullable = false, updatable = false)
    private Instant orderedAt;

    @Column(name = "result_received_at")
    private Instant resultReceivedAt;

    @Column(name = "closed_at")
    private Instant closedAt;

    @Column(name = "last_synced_at")
    private Instant lastSyncedAt;

    protected BackgroundCheckOrderEntity() {}

    public BackgroundCheckOrderEntity(
            UUID id,
            UUID tenantId,
            ApplicationEntity application,
            String provider,
            Set<CheckKind> kinds,
            String disclosureVersion,
            UUID actor) {
        this.id = id;
        this.tenantId = tenantId;
        this.applicationId = application.getId();
        this.jobId = application.getJobId();
        this.candidateProfileId = application.getCandidateProfileId();
        this.provider = provider;
        this.checkKinds = kinds.stream().sorted().map(Enum::name).collect(Collectors.joining(","));
        this.status = CheckStatus.ORDERING;
        this.disclosureVersion = disclosureVersion;
        this.orderedAt = Instant.now();
        setCreatedByUserId(actor);
        setUpdatedByUserId(actor);
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getApplicationId() { return applicationId; }
    public UUID getJobId() { return jobId; }
    public UUID getCandidateProfileId() { return candidateProfileId; }
    public String getProvider() { return provider; }
    public String getProviderCaseId() { return providerCaseId; }
    public void setProviderCaseId(String providerCaseId) { this.providerCaseId = providerCaseId; }
    public CheckStatus getStatus() { return status; }
    public void setStatus(CheckStatus status) { this.status = status; }
    public CheckResult getResult() { return result; }
    public void setResult(CheckResult result) { this.result = result; }
    public String getDisclosureVersion() { return disclosureVersion; }
    public String getFailureCode() { return failureCode; }
    public void setFailureCode(String failureCode) { this.failureCode = failureCode; }
    public Instant getOrderedAt() { return orderedAt; }
    public Instant getResultReceivedAt() { return resultReceivedAt; }
    public void setResultReceivedAt(Instant resultReceivedAt) { this.resultReceivedAt = resultReceivedAt; }
    public Instant getClosedAt() { return closedAt; }
    public void setClosedAt(Instant closedAt) { this.closedAt = closedAt; }
    public Instant getLastSyncedAt() { return lastSyncedAt; }
    public void setLastSyncedAt(Instant lastSyncedAt) { this.lastSyncedAt = lastSyncedAt; }

    public Set<CheckKind> getCheckKinds() {
        EnumSet<CheckKind> kinds = EnumSet.noneOf(CheckKind.class);
        Arrays.stream(checkKinds.split(",")).map(CheckKind::valueOf).forEach(kinds::add);
        return kinds;
    }
}

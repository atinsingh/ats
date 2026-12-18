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
import java.util.UUID;

/**
 * A recruiter's decision on one job requirement for one application (IATS-257): the resume passage
 * it rests on, or the question to ask. Never written by a model.
 */
@Entity
@Access(AccessType.FIELD)
@Table(name = "application_requirement_checks")
public class ApplicationRequirementCheckEntity extends AuditableEntity {

    public enum Status {
        /** Nobody has decided yet. */
        OPEN,
        /** A person read the linked passage and it supports the requirement. */
        VERIFIED,
        /** Unclear from the resume; there is a question to ask. */
        CLARIFY,
        /** A person checked and the resume does not show it. Not proof the person lacks it. */
        NOT_SHOWN
    }

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false, updatable = false)
    private UUID tenantId;

    @Column(name = "application_id", nullable = false, updatable = false)
    private UUID applicationId;

    @Column(name = "requirement_key", nullable = false, updatable = false)
    private String requirementKey;

    @Column(name = "requirement_text", nullable = false, columnDefinition = "text")
    private String requirementText;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false)
    private Status status;

    @Column(name = "resume_id")
    private UUID resumeId;

    @Column(name = "evidence_quote", columnDefinition = "text")
    private String evidenceQuote;

    @Column(name = "evidence_start")
    private Integer evidenceStart;

    @Column(name = "evidence_end")
    private Integer evidenceEnd;

    @Column(name = "question_text", columnDefinition = "text")
    private String questionText;

    public UUID getId() { return id; }
    public void setId(UUID id) { this.id = id; }
    public UUID getTenantId() { return tenantId; }
    public void setTenantId(UUID tenantId) { this.tenantId = tenantId; }
    public UUID getApplicationId() { return applicationId; }
    public void setApplicationId(UUID applicationId) { this.applicationId = applicationId; }
    public String getRequirementKey() { return requirementKey; }
    public void setRequirementKey(String requirementKey) { this.requirementKey = requirementKey; }
    public String getRequirementText() { return requirementText; }
    public void setRequirementText(String requirementText) { this.requirementText = requirementText; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public UUID getResumeId() { return resumeId; }
    public void setResumeId(UUID resumeId) { this.resumeId = resumeId; }
    public String getEvidenceQuote() { return evidenceQuote; }
    public void setEvidenceQuote(String evidenceQuote) { this.evidenceQuote = evidenceQuote; }
    public Integer getEvidenceStart() { return evidenceStart; }
    public void setEvidenceStart(Integer evidenceStart) { this.evidenceStart = evidenceStart; }
    public Integer getEvidenceEnd() { return evidenceEnd; }
    public void setEvidenceEnd(Integer evidenceEnd) { this.evidenceEnd = evidenceEnd; }
    public String getQuestionText() { return questionText; }
    public void setQuestionText(String questionText) { this.questionText = questionText; }
}

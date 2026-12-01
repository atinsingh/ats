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
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** One interview round: focus areas, questions and rubric. No job id means a library kit. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "interview_kits")
public class InterviewKitEntity extends AuditableEntity {

    @Id private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "job_id")
    private UUID jobId;

    @Column(nullable = false, length = 120)
    private String name;

    @Column(nullable = false)
    private int position;

    @Enumerated(EnumType.STRING)
    @Column(name = "interview_type", nullable = false, length = 32)
    private InterviewType interviewType;

    @Column(name = "duration_minutes", nullable = false)
    private int durationMinutes;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "focus_areas", nullable = false)
    private String focusAreas = "[]";

    @Column(name = "archived_at")
    private Instant archivedAt;

    protected InterviewKitEntity() {}

    public InterviewKitEntity(UUID id, UUID tenantId, UUID jobId) {
        this.id = id;
        this.tenantId = tenantId;
        this.jobId = jobId;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getJobId() { return jobId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public int getPosition() { return position; }
    public void setPosition(int position) { this.position = position; }
    public InterviewType getInterviewType() { return interviewType; }
    public void setInterviewType(InterviewType interviewType) { this.interviewType = interviewType; }
    public int getDurationMinutes() { return durationMinutes; }
    public void setDurationMinutes(int durationMinutes) { this.durationMinutes = durationMinutes; }
    public String getFocusAreas() { return focusAreas; }
    public void setFocusAreas(String focusAreas) { this.focusAreas = focusAreas; }
    public Instant getArchivedAt() { return archivedAt; }
    public void archive(Instant at) { this.archivedAt = at; }
}

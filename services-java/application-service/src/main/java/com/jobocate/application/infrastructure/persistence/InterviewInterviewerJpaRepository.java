package com.jobocate.application.infrastructure.persistence;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InterviewInterviewerJpaRepository
        extends JpaRepository<InterviewInterviewerEntity, UUID> {

    List<InterviewInterviewerEntity> findByTenantIdAndInterviewId(UUID tenantId, UUID interviewId);

    List<InterviewInterviewerEntity> findByTenantIdAndInterviewIdIn(
            UUID tenantId, Collection<UUID> interviewIds);

    List<InterviewInterviewerEntity> findByTenantIdAndUserId(UUID tenantId, UUID userId);

    void deleteByTenantIdAndInterviewId(UUID tenantId, UUID interviewId);
}

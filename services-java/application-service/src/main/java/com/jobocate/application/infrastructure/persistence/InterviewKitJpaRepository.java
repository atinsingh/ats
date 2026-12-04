package com.jobocate.application.infrastructure.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InterviewKitJpaRepository extends JpaRepository<InterviewKitEntity, UUID> {

    Optional<InterviewKitEntity> findByTenantIdAndId(UUID tenantId, UUID id);

    List<InterviewKitEntity> findByTenantIdAndJobIdAndArchivedAtIsNullOrderByPositionAscCreatedAtAsc(
            UUID tenantId, UUID jobId);

    List<InterviewKitEntity> findByTenantIdAndJobIdIsNullAndArchivedAtIsNullOrderByNameAsc(
            UUID tenantId);

    long countByTenantIdAndJobIdAndArchivedAtIsNull(UUID tenantId, UUID jobId);
}

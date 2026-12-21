package com.jobocate.job.infrastructure.persistence;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

interface SpringDataJobRepository
        extends JpaRepository<JobEntity, UUID>, JpaSpecificationExecutor<JobEntity> {

    Optional<JobEntity> findByTenantIdAndId(UUID tenantId, UUID id);

    Optional<JobEntity> findByTenantIdAndSlug(UUID tenantId, String slug);
}

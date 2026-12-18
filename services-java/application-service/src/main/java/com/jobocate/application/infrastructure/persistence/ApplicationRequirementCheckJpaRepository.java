package com.jobocate.application.infrastructure.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ApplicationRequirementCheckJpaRepository
        extends JpaRepository<ApplicationRequirementCheckEntity, UUID> {

    List<ApplicationRequirementCheckEntity> findByTenantIdAndApplicationIdOrderByCreatedAtAsc(
            UUID tenantId, UUID applicationId);

    Optional<ApplicationRequirementCheckEntity> findByTenantIdAndApplicationIdAndRequirementKey(
            UUID tenantId, UUID applicationId, String requirementKey);

    List<ApplicationRequirementCheckEntity> findByTenantIdAndApplicationIdIn(
            UUID tenantId, java.util.Collection<UUID> applicationIds);
}

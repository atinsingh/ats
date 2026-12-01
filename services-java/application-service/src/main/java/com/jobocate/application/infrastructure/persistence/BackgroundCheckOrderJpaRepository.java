package com.jobocate.application.infrastructure.persistence;

import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BackgroundCheckOrderJpaRepository extends JpaRepository<BackgroundCheckOrderEntity, UUID> {

    Optional<BackgroundCheckOrderEntity> findByTenantIdAndId(UUID tenantId, UUID id);

    List<BackgroundCheckOrderEntity> findByTenantIdOrderByOrderedAtDesc(UUID tenantId, Pageable page);

    List<BackgroundCheckOrderEntity> findByTenantIdAndStatusInOrderByOrderedAtDesc(
            UUID tenantId, Collection<CheckStatus> statuses, Pageable page);

    List<BackgroundCheckOrderEntity> findByTenantIdAndApplicationIdOrderByOrderedAtDesc(UUID tenantId, UUID applicationId);

    boolean existsByTenantIdAndApplicationIdAndStatusIn(
            UUID tenantId, UUID applicationId, Collection<CheckStatus> statuses);

    /** Webhook lookup: the partner names its case, never our tenant. */
    Optional<BackgroundCheckOrderEntity> findByProviderAndProviderCaseId(String provider, String providerCaseId);
}

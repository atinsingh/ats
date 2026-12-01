package com.jobocate.application.infrastructure.persistence;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BackgroundCheckEventJpaRepository extends JpaRepository<BackgroundCheckEventEntity, UUID> {

    List<BackgroundCheckEventEntity> findByTenantIdAndOrderIdOrderByOccurredAtAsc(UUID tenantId, UUID orderId);
}

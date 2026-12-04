package com.jobocate.application.infrastructure.persistence;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface InterviewBookingLinkJpaRepository
        extends JpaRepository<InterviewBookingLinkEntity, UUID> {

    Optional<InterviewBookingLinkEntity> findByTenantIdAndId(UUID tenantId, UUID id);

    List<InterviewBookingLinkEntity> findByTenantIdAndApplicationIdOrderByCreatedAtDesc(
            UUID tenantId, UUID applicationId);

    /** Candidate-side lookup: the token is the only key; the tenant comes from the row. */
    Optional<InterviewBookingLinkEntity> findByTokenHash(String tokenHash);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<InterviewBookingLinkEntity> findForUpdateByTokenHash(String tokenHash);
}

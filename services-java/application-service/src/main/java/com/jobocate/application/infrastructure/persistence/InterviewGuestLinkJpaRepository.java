package com.jobocate.application.infrastructure.persistence;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface InterviewGuestLinkJpaRepository extends JpaRepository<InterviewGuestLinkEntity, UUID> {

    Optional<InterviewGuestLinkEntity> findByTenantIdAndIdAndInterviewId(UUID tenantId, UUID id, UUID interviewId);

    List<InterviewGuestLinkEntity> findByTenantIdAndInterviewIdOrderByCreatedAtAsc(UUID tenantId, UUID interviewId);

    List<InterviewGuestLinkEntity> findByTenantIdAndIdIn(UUID tenantId, Collection<UUID> ids);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<InterviewGuestLinkEntity> findForUpdateByTokenHash(String tokenHash);

    Optional<InterviewGuestLinkEntity> findByTokenHash(String tokenHash);
}

package com.jobocate.candidate.infrastructure.persistence;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ConsentRecordJpaRepository extends JpaRepository<ConsentRecordEntity, UUID> {

    List<ConsentRecordEntity> findByTenantIdAndCandidateProfileIdOrderByRecordedAtDesc(
            UUID tenantId, UUID candidateProfileId);
}

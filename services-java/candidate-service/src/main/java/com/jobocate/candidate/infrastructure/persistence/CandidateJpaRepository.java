package com.jobocate.candidate.infrastructure.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CandidateJpaRepository extends JpaRepository<CandidateProfileEntity, UUID> {

    List<CandidateProfileEntity> findByTenantIdOrderByCreatedAtDesc(UUID tenantId);

    Optional<CandidateProfileEntity> findByTenantIdAndIdAndDeletedAtIsNull(UUID tenantId, UUID id);

    /** The tenant's profile for an email, matched without case like {@code ux_candidate_profiles_tenant_email}. */
    @Query(
            "select c from CandidateProfileEntity c where c.tenantId = :tenantId"
                    + " and lower(c.email) = lower(:email) and c.deletedAt is null")
    Optional<CandidateProfileEntity> findByTenantAndEmail(
            @Param("tenantId") UUID tenantId, @Param("email") String email);
}

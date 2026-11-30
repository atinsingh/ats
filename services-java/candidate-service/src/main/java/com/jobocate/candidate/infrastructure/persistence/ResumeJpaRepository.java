package com.jobocate.candidate.infrastructure.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ResumeJpaRepository extends JpaRepository<ResumeEntity, UUID> {

    List<ResumeEntity> findByCandidateProfileIdOrderByCreatedAtDesc(UUID candidateProfileId);

    Optional<ResumeEntity> findByIdAndCandidateProfileId(UUID id, UUID candidateProfileId);

    /** The same file already received from this person for this job (a replayed submission). */
    Optional<ResumeEntity> findFirstByTenantIdAndCandidateProfileIdAndJobIdAndContentSha256(
            UUID tenantId, UUID candidateProfileId, UUID jobId, String contentSha256);

    /** The same file already kept for this person, whatever job it came with. */
    Optional<ResumeEntity> findFirstByTenantIdAndCandidateProfileIdAndContentSha256(
            UUID tenantId, UUID candidateProfileId, String contentSha256);

    @Modifying
    @Query("update ResumeEntity r set r.isDefault = false where r.candidateProfileId = :candidate")
    int clearDefaultFor(@Param("candidate") UUID candidateProfileId);
}

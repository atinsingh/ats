package com.jobocate.application.infrastructure.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AiArtifactJpaRepository extends JpaRepository<AiArtifactEntity, UUID> {

    Optional<AiArtifactEntity> findByTenantIdAndId(UUID tenantId, UUID id);

    Optional<AiArtifactEntity> findByTenantIdAndIdempotencyKey(UUID tenantId, String idempotencyKey);

    /** IATS-271: the candidate updates drafted from one submittal's client answers. */
    List<AiArtifactEntity> findByTenantIdAndKindAndIdempotencyKeyStartingWith(
            UUID tenantId, AiArtifactKind kind, String prefix);

    List<AiArtifactEntity> findByTenantIdAndSubjectEntityTypeAndSubjectEntityIdOrderByCreatedAtDesc(
            UUID tenantId, AiArtifactSubjectType subjectType, UUID subjectId, Pageable page);

    List<AiArtifactEntity> findByTenantIdAndRequestedByUserIdOrderByCreatedAtDesc(
            UUID tenantId, UUID requestedByUserId, Pageable page);

    List<AiArtifactEntity> findByTenantIdAndKindOrderByCreatedAtDesc(
            UUID tenantId, AiArtifactKind kind, Pageable page);

    /** The review queue leaves out kinds a person reviews elsewhere (client reply proposals, IATS-273). */
    List<AiArtifactEntity> findByTenantIdAndStatusAndKindNotOrderByCreatedAtAsc(
            UUID tenantId, AiArtifactStatus status, AiArtifactKind kind, Pageable page);

    List<AiArtifactEntity> findByTenantIdAndStatusOrderByCreatedAtAsc(
            UUID tenantId, AiArtifactStatus status, Pageable page);
}

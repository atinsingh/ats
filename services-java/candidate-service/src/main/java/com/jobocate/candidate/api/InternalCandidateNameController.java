package com.jobocate.candidate.api;

import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-271: for application-service only, behind the full internal token on {@code /internal/**}
 * (not a portal route). A client who sees people by initials must not read their name in a summary,
 * so application-service masks the name on record, not the one a browser sent. Only the name is
 * returned. The tenant is the caller's, sent in the header; another firm's or an erased person is 404.
 */
@RestController
@RequestMapping("/internal/v1/candidates")
public class InternalCandidateNameController {

    private final CandidateJpaRepository candidates;

    public InternalCandidateNameController(CandidateJpaRepository candidates) {
        this.candidates = candidates;
    }

    public record CandidateName(String fullName) {}

    @GetMapping("/{id}/name")
    @Transactional(readOnly = true)
    public ResponseEntity<CandidateName> name(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId, @PathVariable("id") UUID id) {
        return candidates.findByTenantIdAndIdAndDeletedAtIsNull(tenantId, id)
                .map(c -> ResponseEntity.ok(new CandidateName(c.getFullName())))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}

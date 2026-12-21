package com.jobocate.candidate.api;

import com.jobocate.candidate.application.CandidateSearchIndex;
import com.jobocate.candidate.application.TalentSearchService;
import com.jobocate.candidate.application.TalentSearchService.Match;
import com.jobocate.candidate.application.TalentSearchService.Query;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.platform.tenant.TenantContext;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/candidates")
public class CandidateController {

    private final CandidateJpaRepository candidates;
    private final TalentSearchService search;
    private final CandidateSearchIndex index;

    public CandidateController(
            CandidateJpaRepository candidates, TalentSearchService search, CandidateSearchIndex index) {
        this.candidates = candidates;
        this.search = search;
        this.index = index;
    }

    /**
     * Your own database, ranked by a job's must-haves. Read-only: nothing here contacts anyone.
     */
    @PostMapping("/search")
    public List<Match> search(@RequestBody Query query) {
        return search.search(query);
    }

    static final int MAX_LIST = 200;

    /**
     * The newest people, or those named in {@code ids}, or those whose name, email, headline or city
     * has what was typed in {@code q}. Never the whole firm: it can hold a million people.
     */
    @GetMapping
    public List<CandidateResponse> list(
            @RequestParam(name = "q", required = false) String q,
            @RequestParam(name = "ids", required = false) List<UUID> ids,
            @RequestParam(name = "limit", defaultValue = "200") int limit) {
        UUID tenant = TenantContext.requireTenant();
        int n = Math.max(1, Math.min(limit, MAX_LIST));
        if (ids == null && (q == null || q.isBlank())) {
            return candidates.findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(tenant, PageRequest.of(0, n)).stream()
                    .map(CandidateResponse::from)
                    .toList();
        }
        List<UUID> wanted = ids != null ? ids.stream().distinct().limit(MAX_LIST).toList() : index.named(tenant, q, n);
        Map<UUID, CandidateProfileEntity> byId = candidates.findByTenantIdAndDeletedAtIsNullAndIdIn(tenant, wanted).stream()
                .collect(Collectors.toMap(CandidateProfileEntity::getId, c -> c));
        return wanted.stream().map(byId::get).filter(Objects::nonNull).map(CandidateResponse::from).toList();
    }

    /** How many people the firm holds. For a very large firm the number can be a few minutes old. */
    @GetMapping("/count")
    public CandidateSearchIndex.Counts count() {
        return index.counts(TenantContext.requireTenant());
    }

    /** Recruiter-side detail. Another tenant's or a deleted candidate is a 404. */
    @GetMapping("/{id}")
    public CandidateDetailResponse get(@PathVariable("id") UUID id) {
        UUID tenant = TenantContext.requireTenant();
        return candidates
                .findByTenantIdAndIdAndDeletedAtIsNull(tenant, id)
                .map(CandidateDetailResponse::from)
                .orElseThrow(() -> new CandidateNotFoundException(id));
    }

    public record CandidateDetailResponse(
            String id,
            String email,
            String fullName,
            String headline,
            String summary,
            String locationCity,
            String locationRegion,
            String locationCountry,
            String availability,
            String visibility,
            boolean consentSearchable) {
        static CandidateDetailResponse from(CandidateProfileEntity c) {
            return new CandidateDetailResponse(
                    c.getId().toString(),
                    c.getEmail(),
                    c.getFullName(),
                    c.getHeadline(),
                    c.getSummary(),
                    c.getLocationCity(),
                    c.getLocationRegion(),
                    c.getLocationCountry(),
                    c.getAvailability() == null ? null : c.getAvailability().name(),
                    c.getProfileVisibility() == null ? null : c.getProfileVisibility().name(),
                    c.isConsentSearchable());
        }
    }

    public record CandidateResponse(String id, String email, String fullName, String headline) {
        static CandidateResponse from(CandidateProfileEntity c) {
            return new CandidateResponse(
                    c.getId().toString(), c.getEmail(), c.getFullName(), c.getHeadline());
        }
    }
}

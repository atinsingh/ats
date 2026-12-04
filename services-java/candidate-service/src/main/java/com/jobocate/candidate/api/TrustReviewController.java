package com.jobocate.candidate.api;

import com.jobocate.candidate.application.PrivacyException;
import com.jobocate.candidate.application.TrustReviewService;
import com.jobocate.candidate.application.TrustReviewService.ReviewItem;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** IATS-227: people whose Trust needs a closer look, found when their resume was read. */
@RestController
public class TrustReviewController {

    private final TrustReviewService review;

    public TrustReviewController(TrustReviewService review) {
        this.review = review;
    }

    @GetMapping("/api/v1/candidates/trust-review")
    public List<ReviewItem> open() {
        return review.open(TenantContext.requireTenant());
    }

    @PostMapping("/api/v1/candidates/{id}/trust-review/seen")
    public ResponseEntity<Void> seen(@PathVariable("id") UUID id) {
        // The signed-in person, never a header the caller chose.
        if (!review.markSeen(TenantContext.requireTenant(), id, UserContext.currentUserOrNull())) {
            throw new PrivacyException(PrivacyException.Kind.CANDIDATE_NOT_FOUND, "candidate not found");
        }
        return ResponseEntity.noContent().build();
    }
}

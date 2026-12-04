package com.jobocate.candidate.api;

import com.jobocate.candidate.application.FitService;
import com.jobocate.candidate.application.FitService.FitResult;
import com.jobocate.candidate.application.FitService.Ranking;
import com.jobocate.candidate.application.FitService.Requirements;
import com.jobocate.platform.tenant.TenantContext;
import java.util.UUID;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Fit Score for one person, and the firm's vault ranked for an order. The recruiter screen sends
 * the order's skills and minimum years. Recruiter roles. Advisory only.
 */
@RestController
public class FitController {

    private final FitService fit;

    public FitController(FitService fit) {
        this.fit = fit;
    }

    @PostMapping("/api/v1/candidates/{id}/fit")
    public FitResult fit(@PathVariable("id") UUID id, @RequestBody Requirements body) {
        return fit.fit(TenantContext.requireTenant(), id, body);
    }

    @PostMapping("/api/v1/fit/rank")
    public Ranking rank(@RequestBody Requirements body) {
        return fit.rank(TenantContext.requireTenant(), body);
    }
}

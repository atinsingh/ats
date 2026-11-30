package com.jobocate.candidate.api;

import com.jobocate.candidate.application.TrustService;
import com.jobocate.candidate.application.TrustService.TrustReport;
import com.jobocate.platform.tenant.TenantContext;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** Trust Score for a candidate in the recruiter's firm. Recruiter roles (candidates path). */
@RestController
public class TrustController {

    private final TrustService trust;

    public TrustController(TrustService trust) {
        this.trust = trust;
    }

    @GetMapping("/api/v1/candidates/{id}/trust")
    public TrustReport trust(@PathVariable("id") UUID id) {
        return trust.report(TenantContext.requireTenant(), id);
    }
}

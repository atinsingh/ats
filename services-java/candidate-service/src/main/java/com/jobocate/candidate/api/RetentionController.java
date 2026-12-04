package com.jobocate.candidate.api;

import com.jobocate.candidate.application.RetentionService;
import com.jobocate.candidate.application.RetentionService.DueCandidate;
import com.jobocate.candidate.application.RetentionService.PurgeResult;
import com.jobocate.candidate.application.RetentionService.RetentionRule;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The firm's retention rule, who is past it, holds, and purge. Reading and holds: recruiter roles.
 * Changing the rule and purging: tenant admins (see SecurityConfig).
 */
@RestController
@RequestMapping("/api/v1/privacy/retention")
public class RetentionController {

    private final RetentionService retention;

    public RetentionController(RetentionService retention) {
        this.retention = retention;
    }

    public record RuleRequest(Integer retentionMonths) {}

    public record HoldRequest(UUID candidateProfileId, Instant until) {}

    @GetMapping
    public RetentionRule rule() {
        return retention.rule(TenantContext.requireTenant());
    }

    @PutMapping
    public RetentionRule setRule(@RequestBody RuleRequest body) {
        return retention.setRule(TenantContext.requireTenant(), UserContext.currentUserOrNull(), body.retentionMonths());
    }

    @GetMapping("/due")
    public List<DueCandidate> due(@RequestParam(value = "limit", defaultValue = "100") int limit) {
        return retention.due(TenantContext.requireTenant(), Instant.now(), limit);
    }

    @PostMapping("/hold")
    public ResponseEntity<Void> hold(@RequestBody HoldRequest body) {
        retention.hold(TenantContext.requireTenant(), body.candidateProfileId(), body.until());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/purge")
    public PurgeResult purge() {
        return retention.purge(TenantContext.requireTenant(), UserContext.currentUserOrNull(), Instant.now());
    }
}

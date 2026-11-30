package com.jobocate.candidate.api;

import com.jobocate.candidate.application.PrivacyService;
import com.jobocate.candidate.application.PrivacyService.CreateCommand;
import com.jobocate.candidate.application.PrivacyService.PrivacyRequest;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Candidate access and deletion requests for a firm. Tenant from the recruiter's sign-in. Logging,
 * listing and exporting: recruiter roles. Erasing: tenant admins (see SecurityConfig).
 */
@RestController
@RequestMapping("/api/v1/privacy/requests")
public class PrivacyController {

    private final PrivacyService privacy;

    public PrivacyController(PrivacyService privacy) {
        this.privacy = privacy;
    }

    public record CreateRequest(
            UUID candidateProfileId, PrivacyService.Kind kind, String requesterContact, String note, Instant receivedAt) {}

    public record DeclineRequest(String reason) {}

    @PostMapping
    public ResponseEntity<PrivacyRequest> create(@RequestBody CreateRequest body) {
        PrivacyRequest created = privacy.create(
                TenantContext.requireTenant(),
                UserContext.currentUserOrNull(),
                new CreateCommand(body.candidateProfileId(), body.kind(), body.requesterContact(), body.note(), body.receivedAt()));
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping
    public List<PrivacyRequest> list(@RequestParam(value = "status", required = false) String status) {
        return privacy.list(TenantContext.requireTenant(), status);
    }

    @GetMapping("/{id}")
    public PrivacyRequest get(@PathVariable("id") UUID id) {
        return privacy.get(TenantContext.requireTenant(), id);
    }

    @GetMapping(path = "/{id}/export", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> export(@PathVariable("id") UUID id) {
        String json = privacy.export(TenantContext.requireTenant(), UserContext.currentUserOrNull(), id);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"access-request-" + id + ".json\"")
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .contentType(MediaType.APPLICATION_JSON)
                .body(json);
    }

    @PostMapping("/{id}/erase")
    public PrivacyRequest erase(@PathVariable("id") UUID id) {
        return privacy.erase(TenantContext.requireTenant(), UserContext.currentUserOrNull(), id);
    }

    @PostMapping("/{id}/decline")
    public PrivacyRequest decline(@PathVariable("id") UUID id, @RequestBody DeclineRequest body) {
        return privacy.decline(TenantContext.requireTenant(), UserContext.currentUserOrNull(), id, body.reason());
    }
}

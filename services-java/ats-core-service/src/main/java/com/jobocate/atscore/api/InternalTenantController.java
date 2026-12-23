package com.jobocate.atscore.api;

import com.jobocate.atscore.infrastructure.persistence.TenantJpaRepository;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-271: for application-service only, behind the full internal token on {@code /internal/**}
 * (not a portal route). A client's shortlist link shows the name of the firm that made it, read here
 * for the caller's own tenant (sent in the header, from the caller's trusted auth), never from a
 * request body. Only the display name is returned.
 */
@RestController
@RequestMapping("/internal/v1/tenants")
public class InternalTenantController {

    private final TenantJpaRepository tenants;

    public InternalTenantController(TenantJpaRepository tenants) {
        this.tenants = tenants;
    }

    public record FirmProfile(String displayName) {}

    @GetMapping("/current")
    @Transactional(readOnly = true)
    public ResponseEntity<FirmProfile> current(@RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId) {
        return tenants.findById(tenantId)
                .map(t -> ResponseEntity.ok(new FirmProfile(t.getDisplayName())))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}

package com.jobocate.admin.api;

import com.jobocate.admin.application.AuditLogService;
import com.jobocate.admin.application.AuditLogService.Page;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * A firm's own audit log (IATS-216). Firm admin and compliance roles; see SecurityConfig. The firm is
 * always the caller's tenant from trusted auth; there is no tenant parameter.
 */
@RestController
public class AuditEventController {

    private final AuditLogService audit;

    public AuditEventController(AuditLogService audit) {
        this.audit = audit;
    }

    @GetMapping("/api/v1/audit-events")
    public Page list(
            @RequestParam(name = "action", required = false) String action,
            @RequestParam(name = "actor", required = false) UUID actor,
            @RequestParam(name = "from", required = false) Instant from,
            @RequestParam(name = "before", required = false) Instant before,
            @RequestParam(name = "beforeId", required = false) UUID beforeId,
            @RequestParam(name = "limit", defaultValue = "50") int limit) {
        return audit.list(TenantContext.requireTenant(), action, actor, from, before, beforeId, limit);
    }
}

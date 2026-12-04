package com.jobocate.application.api;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.integration.bullhorn.BullhornLinks;
import com.jobocate.application.integration.bullhorn.BullhornSettings;
import com.jobocate.application.integration.bullhorn.BullhornSyncService;
import com.jobocate.application.integration.bullhorn.BullhornSyncService.RunResult;
import com.jobocate.application.integration.bullhorn.BullhornSyncService.Status;
import com.jobocate.platform.tenant.TenantContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Bullhorn sync for the firm's admins (IATS-244): see how it is doing, link a record to its
 * Bullhorn twin, and run a pass now. Tenant comes only from the signed-in identity.
 */
@RestController
@RequestMapping("/api/v1/integrations/bullhorn")
public class BullhornController {

    private final BullhornSyncService sync;
    private final BullhornLinks links;
    private final BullhornSettings settings;

    public BullhornController(BullhornSyncService sync, BullhornLinks links, BullhornSettings settings) {
        this.sync = sync;
        this.links = links;
        this.settings = settings;
    }

    @GetMapping
    public Status status() {
        return sync.status(TenantContext.requireTenant());
    }

    public record LinkRequest(
            @NotNull @Pattern(regexp = "Candidate|JobOrder|ClientCorporation|ClientContact") String entity,
            @NotNull UUID localId,
            @NotNull @Positive Long bullhornId) {}

    /**
     * Links a candidate, job order, client or contact to its Bullhorn record. Submittals and
     * placements are linked by the sync itself.
     */
    @PostMapping("/links")
    public void link(@Valid @RequestBody LinkRequest body) {
        UUID tenant = TenantContext.requireTenant();
        links.byRemote(tenant, body.entity(), body.bullhornId()).ifPresent(l -> {
            if (!l.localId().equals(body.localId())) {
                throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.CONFLICT,
                        "That Bullhorn record is already linked to another " + body.entity());
            }
        });
        links.put(tenant, body.entity(), body.localId(), body.bullhornId(), null);
    }

    @PostMapping("/sync")
    public RunResult runNow() {
        UUID tenant = TenantContext.requireTenant();
        if (!settings.enabled() || !tenant.equals(settings.tenantId())) {
            throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.CONFLICT,
                    "Bullhorn sync is not switched on for this firm");
        }
        return sync.run();
    }
}

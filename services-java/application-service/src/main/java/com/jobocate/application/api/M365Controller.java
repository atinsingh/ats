package com.jobocate.application.api;

import com.jobocate.application.integration.m365.M365Client.Busy;
import com.jobocate.application.integration.m365.M365Service;
import com.jobocate.application.integration.m365.M365Service.Status;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The signed-in recruiter's Microsoft 365 connection (IATS-249). Tenant and user come only from
 * the signed-in identity; one recruiter can never use another's mailbox.
 */
@RestController
@RequestMapping("/api/v1/m365")
public class M365Controller {

    private final M365Service m365;

    public M365Controller(M365Service m365) {
        this.m365 = m365;
    }

    private static UUID user() {
        UUID u = UserContext.currentUserOrNull();
        if (u == null) {
            throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.UNAUTHORIZED, "Sign in first");
        }
        return u;
    }

    @GetMapping
    public Status status() {
        return m365.status(TenantContext.requireTenant(), user());
    }

    @PostMapping("/connect")
    public Map<String, String> connect() {
        return Map.of("url", m365.connectUrl(TenantContext.requireTenant(), user()));
    }

    public record CompleteRequest(@NotBlank String code, @NotBlank String state) {}

    @PostMapping("/connect/complete")
    public Status complete(@Valid @RequestBody CompleteRequest body) {
        return m365.complete(TenantContext.requireTenant(), user(), body.code(), body.state());
    }

    @DeleteMapping("/connection")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disconnect() {
        m365.disconnect(TenantContext.requireTenant(), user());
    }

    public record SendRequest(@NotNull UUID artifactId, @NotBlank String to, @NotBlank String subject) {}

    @PostMapping("/send")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void send(@Valid @RequestBody SendRequest body) {
        m365.sendApproved(TenantContext.requireTenant(), user(), body.artifactId(), body.to(), body.subject());
    }

    @GetMapping("/sent")
    public List<UUID> sent(@RequestParam(name = "artifactId", required = false) List<UUID> artifactIds) {
        return m365.sent(TenantContext.requireTenant(), artifactIds);
    }

    public record BusyRequest(@NotNull List<String> emails, @NotNull Instant start, @NotNull Instant end) {}

    @PostMapping("/free-busy")
    public List<Busy> freeBusy(@Valid @RequestBody BusyRequest body) {
        return m365.busy(TenantContext.requireTenant(), user(), body.emails(), body.start(), body.end());
    }
}

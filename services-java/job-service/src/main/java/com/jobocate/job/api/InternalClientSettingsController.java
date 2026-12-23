package com.jobocate.job.api;

import com.jobocate.job.application.ClientService;
import com.jobocate.job.infrastructure.persistence.ClientEntity.CandidateNameDisplay;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-271: for application-service only, behind the full internal token on {@code /internal/**}
 * (not a portal route). It reads how a client wants candidates' names shown before a shortlist
 * link is made, so the client's choice is enforced on the server. The tenant is the caller's, sent
 * in the header; a client in another firm is 404.
 */
@RestController
@RequestMapping("/internal/v1/clients")
public class InternalClientSettingsController {

    private final ClientService clients;

    public InternalClientSettingsController(ClientService clients) {
        this.clients = clients;
    }

    public record ShortlistSettings(CandidateNameDisplay candidateNameDisplay) {}

    @GetMapping("/{id}/shortlist-settings")
    public ResponseEntity<ShortlistSettings> shortlistSettings(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId, @PathVariable("id") UUID id) {
        return clients.nameDisplay(tenantId, id)
                .map(d -> ResponseEntity.ok(new ShortlistSettings(d)))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}

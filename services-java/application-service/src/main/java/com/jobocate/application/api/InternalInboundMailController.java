package com.jobocate.application.api;

import com.jobocate.application.mail.InboundMailService;
import com.jobocate.application.mail.InboundMailService.Incoming;
import com.jobocate.application.mail.InboundMailService.Received;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-273: called by inbound-mail-service with the full internal token ({@code /internal/**}).
 * No tenant header is read: the tenant comes from the recipient's verified domain and token rows.
 * The address travels in the body so it never reaches access logs.
 */
@RestController
@RequestMapping("/internal/v1/inbound-mail")
public class InternalInboundMailController {

    private final InboundMailService inbound;

    public InternalInboundMailController(InboundMailService inbound) {
        this.inbound = inbound;
    }

    public record RecipientRequest(String address) {}

    @PostMapping("/recipients")
    public ResponseEntity<Map<String, Boolean>> recipient(@RequestBody RecipientRequest b) {
        return b != null && inbound.accepts(b.address())
                ? ResponseEntity.ok(Map.of("accept", true))
                : ResponseEntity.notFound().build();
    }

    @PostMapping
    public Received receive(@RequestBody Incoming body) {
        return inbound.receive(body);
    }
}

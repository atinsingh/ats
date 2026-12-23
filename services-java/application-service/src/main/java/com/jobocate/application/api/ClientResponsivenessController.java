package com.jobocate.application.api;

import com.jobocate.application.application.ShortlistService;
import com.jobocate.application.application.ShortlistService.Responsiveness;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-271: how quickly a client answers its shortlist links. The client itself lives in
 * job-service; this counts only the caller's own firm's links, so another firm's id reads as none.
 */
@RestController
@RequestMapping("/api/v1/clients")
public class ClientResponsivenessController {

    private final ShortlistService shortlists;

    public ClientResponsivenessController(ShortlistService shortlists) {
        this.shortlists = shortlists;
    }

    @GetMapping("/{clientId}/responsiveness")
    public Responsiveness responsiveness(@PathVariable("clientId") UUID clientId) {
        return shortlists.responsiveness(clientId);
    }
}

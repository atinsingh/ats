package com.jobocate.application.api;

import com.jobocate.application.application.ShortlistService;
import com.jobocate.application.application.ShortlistService.ClientView;
import com.jobocate.application.application.ShortlistService.Decision;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import java.util.UUID;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-239: client side of shortlist links, called by the job portal's server with the internal
 * token. The link token travels in the body. The client sees only the names and summaries the
 * recruiter chose to share, and where each person stands with them.
 */
@RestController
@RequestMapping("/internal/v1/shortlists")
public class InternalShortlistController {

    private final ShortlistService service;

    public InternalShortlistController(ShortlistService service) {
        this.service = service;
    }

    public record TokenRequest(String token) {}

    /** {@code availability}: the client's interview times, only with INTERVIEW (IATS-271). */
    public record RespondRequest(
            String token, UUID submittalId, Decision decision, PassReason reason, String note, String availability) {}

    @PostMapping("/lookup")
    public ClientView lookup(@RequestBody TokenRequest body) {
        return service.lookup(body.token());
    }

    @PostMapping("/respond")
    public ClientView respond(@RequestBody RespondRequest body) {
        return service.respond(
                body.token(), body.submittalId(), body.decision(), body.reason(), body.note(), body.availability());
    }
}

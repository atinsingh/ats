package com.jobocate.application.api;

import com.jobocate.application.application.ShortlistService;
import com.jobocate.application.application.ShortlistService.CreateCommand;
import com.jobocate.application.application.ShortlistService.Created;
import com.jobocate.application.application.ShortlistService.LinkSummary;
import com.jobocate.platform.security.UserContext;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-239: recruiter side of client shortlist links. Under /api/v1/submittals so it takes the
 * submittal roles in SecurityConfig. The token is returned once, at creation.
 */
@RestController
@RequestMapping("/api/v1/submittals/shortlists")
public class ShortlistController {

    private final ShortlistService service;

    public ShortlistController(ShortlistService service) {
        this.service = service;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Created create(@RequestBody CreateCommand body) {
        return service.create(body, UserContext.currentUserOrNull());
    }

    public record AnswerRequest(UUID submittalId, String answer) {}

    /** Answers the client's question on the link they already hold. Nothing is sent. */
    @PostMapping("/answers")
    public ResponseEntity<Void> answer(@RequestBody AnswerRequest body) {
        service.answer(body.submittalId(), body.answer(), UserContext.currentUserOrNull());
        return ResponseEntity.noContent().build();
    }

    @GetMapping
    public List<LinkSummary> list(@RequestParam(name = "jobId", required = false) UUID jobId) {
        return service.list(jobId);
    }

    public record ReplyByRequest(List<UUID> submittalIds) {}

    /** IATS-271: reply-by dates for the submittals a page shows. A read, sent as POST for the id list. */
    @PostMapping("/reply-by")
    public List<ShortlistService.ReplyBy> replyBy(@RequestBody ReplyByRequest body) {
        return service.replyBy(body.submittalIds());
    }

    /** The recruiter opened a reminder in their own mail app. Records when; sends nothing. */
    @PostMapping("/{id}/reminded")
    public ResponseEntity<Void> reminded(@PathVariable("id") UUID id) {
        service.reminded(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/revoke")
    public ResponseEntity<Void> revoke(@PathVariable("id") UUID id) {
        service.revoke(id);
        return ResponseEntity.noContent().build();
    }
}

package com.jobocate.application.api;

import com.jobocate.application.application.MailErasureReview;
import com.jobocate.application.application.MailErasureReview.Item;
import com.jobocate.application.application.MailErasureReview.Remaining;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** IATS-273: the erasure review queue. Firm admins only (SecurityConfig); tenant from trusted auth. */
@RestController
@RequestMapping("/api/v1/mail/erasure-review")
public class MailErasureReviewController {

    private static final String USER = "X-Jobocate-User-Id";

    private final MailErasureReview review;

    public MailErasureReviewController(MailErasureReview review) {
        this.review = review;
    }

    public record RedactRequest(String text) {}

    @GetMapping
    public List<Item> list() {
        return review.list();
    }

    @GetMapping("/count")
    public Remaining count() {
        return review.count();
    }

    @PostMapping("/{id}/delete")
    public Remaining delete(@PathVariable("id") UUID id, @RequestHeader(value = USER, required = false) UUID actor) {
        return review.delete(id, actor);
    }

    @PostMapping("/{id}/redact")
    public Remaining redact(@PathVariable("id") UUID id, @RequestBody(required = false) RedactRequest body,
                            @RequestHeader(value = USER, required = false) UUID actor) {
        return review.redact(id, body == null ? null : body.text(), actor);
    }

    @PostMapping("/{id}/dismiss")
    public Remaining dismiss(@PathVariable("id") UUID id, @RequestHeader(value = USER, required = false) UUID actor) {
        return review.dismiss(id, actor);
    }
}

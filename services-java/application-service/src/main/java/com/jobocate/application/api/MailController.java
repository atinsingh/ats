package com.jobocate.application.api;

import com.jobocate.application.application.SubmittalDecisions.Decision;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.mail.DecisionAuditExport;
import com.jobocate.application.mail.InboundMailService;
import com.jobocate.application.mail.InboundMailService.DecisionView;
import com.jobocate.application.mail.InboundMailService.InboundView;
import com.jobocate.application.mail.MailDomainService;
import com.jobocate.application.mail.MailSenderService;
import com.jobocate.application.mail.SubmittalMailService;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-273: the agency's sending domain, each recruiter's sending address, replies waiting for a
 * person, and the capture audit. Tenant from trusted auth only; domain changes are admins only (see
 * SecurityConfig). Nothing here decides for a person: proposals are confirmed by a recruiter.
 */
@RestController
@RequestMapping("/api/v1/mail")
public class MailController {

    private static final String USER = "X-Jobocate-User-Id";

    private final MailDomainService domains;
    private final MailSenderService senders;
    private final InboundMailService inbound;
    private final SubmittalMailService mail;
    private final DecisionAuditExport audit;

    public MailController(MailDomainService domains, MailSenderService senders, InboundMailService inbound,
                          SubmittalMailService mail, DecisionAuditExport audit) {
        this.domains = domains;
        this.senders = senders;
        this.inbound = inbound;
        this.mail = mail;
        this.audit = audit;
    }

    public record DomainRequest(String domain) {}

    public record SenderRequest(String localPart, String displayName, String copyTo, String timeZone) {}

    public record ReplyRequest(String body) {}

    public record ConfirmRequest(
            UUID submittalId, Decision decision, PassReason passReason, String note, Boolean reviewed,
            Boolean warningAcknowledged) {}

    public record WrongMatchRequest(String note) {}

    @GetMapping("/domain")
    public MailDomainService.View domain() {
        return domains.current().orElseThrow(() -> new ApplicationException(
                ApplicationErrorCodes.MAIL_DOMAIN_NOT_FOUND, HttpStatus.NOT_FOUND, "No sending domain yet"));
    }

    @PostMapping("/domain")
    @ResponseStatus(HttpStatus.CREATED)
    public MailDomainService.View register(@RequestBody DomainRequest body, @RequestHeader(value = USER, required = false) UUID actor) {
        return domains.register(body == null ? null : body.domain(), actor);
    }

    @PostMapping("/domain/verify")
    public MailDomainService.View verify(@RequestHeader(value = USER, required = false) UUID actor) {
        return domains.verify(actor);
    }

    @DeleteMapping("/domain")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove() {
        domains.delete();
    }

    /** Replies and calls waiting on a person, and the open submittals they hold from any chase. */
    @GetMapping("/waiting")
    public InboundMailService.Waiting waiting() {
        return inbound.waiting();
    }

    @GetMapping("/sender")
    public MailSenderService.Sender sender(@RequestHeader(value = USER, required = false) UUID actor) {
        return senders.mine(actor).orElseThrow(() -> new ApplicationException(
                ApplicationErrorCodes.MAIL_SENDER_MISSING, HttpStatus.NOT_FOUND, "No sending address yet"));
    }

    @PutMapping("/sender")
    public MailSenderService.Sender saveSender(@RequestBody SenderRequest b, @RequestHeader(value = USER, required = false) UUID actor) {
        return senders.save(actor, b.localPart(), b.displayName(), b.copyTo(), b.timeZone());
    }

    @GetMapping("/inbound")
    public List<InboundView> inbound(@RequestParam(name = "open", defaultValue = "true") boolean open) {
        return inbound.list(open);
    }

    @PostMapping("/inbound/{id}/confirm")
    public InboundView confirm(@PathVariable("id") UUID id, @RequestBody ConfirmRequest b,
                               @RequestHeader(value = USER, required = false) UUID actor) {
        return inbound.confirm(id, b.submittalId(), b.decision(), b.passReason(), b.note(),
                Boolean.TRUE.equals(b.reviewed()), Boolean.TRUE.equals(b.warningAcknowledged()), actor);
    }

    @PostMapping("/inbound/{id}/dismiss")
    public InboundView dismiss(@PathVariable("id") UUID id, @RequestHeader(value = USER, required = false) UUID actor) {
        return inbound.dismiss(id, actor);
    }

    @PostMapping("/threads/{id}/reply")
    @ResponseStatus(HttpStatus.CREATED)
    public SubmittalMailService.Sent reply(@PathVariable("id") UUID id, @RequestBody ReplyRequest b,
                                           @RequestHeader(value = USER, required = false) UUID actor) {
        return mail.reply(id, b == null ? null : b.body(), actor);
    }

    @PostMapping("/decisions/{id}/wrong-match")
    public DecisionView wrongMatch(@PathVariable("id") UUID id, @RequestBody(required = false) WrongMatchRequest b,
                                   @RequestHeader(value = USER, required = false) UUID actor) {
        return inbound.wrongMatch(id, b == null ? null : b.note(), actor);
    }

    @GetMapping(value = "/decisions/export.csv", produces = "text/csv")
    public ResponseEntity<String> export() {
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv"))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"decision-capture.csv\"")
                .body(audit.csv());
    }
}

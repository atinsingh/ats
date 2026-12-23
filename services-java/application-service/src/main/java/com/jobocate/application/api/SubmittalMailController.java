package com.jobocate.application.api;

import com.jobocate.application.application.SubmittalDecisions.Channel;
import com.jobocate.application.application.SubmittalDecisions.Decision;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.mail.InboundMailService;
import com.jobocate.application.mail.InboundMailService.DecisionView;
import com.jobocate.application.mail.InboundMailService.InboundView;
import com.jobocate.application.mail.SubmittalMailService;
import com.jobocate.application.mail.SubmittalMailService.MailRequest;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** IATS-273: send a submittal from Insyght, its threads, and decisions logged by a person. */
@RestController
@RequestMapping("/api/v1/submittals/{id}")
public class SubmittalMailController {

    private static final String USER = "X-Jobocate-User-Id";

    private final SubmittalMailService mail;
    private final InboundMailService inbound;

    public SubmittalMailController(SubmittalMailService mail, InboundMailService inbound) {
        this.mail = mail;
        this.inbound = inbound;
    }

    public record SendRequest(String toEmail, String toName, String subject, String body, Boolean attachCv,
                              Boolean approved, String approvalToken) {
        MailRequest mail() {
            return new MailRequest(toEmail, toName, subject, body, Boolean.TRUE.equals(attachCv));
        }
    }

    public record DecisionRequest(Decision decision, PassReason passReason, String note, Channel channel, Instant receivedAt) {}

    public record CallRequest(String note) {}

    @PostMapping("/mail/preview")
    public SubmittalMailService.Preview preview(@PathVariable("id") UUID id, @RequestBody SendRequest b,
                                                @RequestHeader(value = USER, required = false) UUID actor) {
        return mail.preview(id, b.mail(), actor);
    }

    @PostMapping("/mail/send")
    @ResponseStatus(HttpStatus.CREATED)
    public SubmittalMailService.Sent send(@PathVariable("id") UUID id, @RequestBody SendRequest b,
                                          @RequestHeader(value = USER, required = false) UUID actor) {
        if (!Boolean.TRUE.equals(b.approved())) {
            throw new com.jobocate.application.domain.ApplicationException(
                    com.jobocate.application.domain.ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST,
                    "Approve the preview before sending");
        }
        return mail.send(id, b.mail(), b.approvalToken(), actor);
    }

    @GetMapping("/mail/threads")
    public List<SubmittalMailService.ThreadView> threads(@PathVariable("id") UUID id) {
        return mail.threads(id);
    }

    @PostMapping("/decisions")
    @ResponseStatus(HttpStatus.CREATED)
    public DecisionView logDecision(@PathVariable("id") UUID id, @RequestBody DecisionRequest b,
                                    @RequestHeader(value = USER, required = false) UUID actor) {
        return inbound.logDecision(id, b.decision(), b.passReason(), b.note(), b.channel(), b.receivedAt(), actor);
    }

    @GetMapping("/decisions")
    public List<DecisionView> decisions(@PathVariable("id") UUID id) {
        return inbound.decisions(id);
    }

    @PostMapping("/calls")
    @ResponseStatus(HttpStatus.CREATED)
    public InboundView call(@PathVariable("id") UUID id, @RequestBody CallRequest b,
                            @RequestHeader(value = USER, required = false) UUID actor) {
        return inbound.logCall(id, b == null ? null : b.note(), actor);
    }
}

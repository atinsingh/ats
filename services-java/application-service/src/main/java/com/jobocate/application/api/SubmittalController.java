package com.jobocate.application.api;

import com.jobocate.application.application.SubmittalService;
import com.jobocate.application.application.SubmittalService.CreateCommand;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import java.math.BigDecimal;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Submittals. Recruiter roles only; see SecurityConfig. Nothing here contacts a client. */
@RestController
@RequestMapping("/api/v1/submittals")
public class SubmittalController {

    private static final String USER = "X-Jobocate-User-Id";

    private final SubmittalService service;
    private final com.jobocate.application.application.CandidateUpdateService updates;
    private final com.jobocate.application.mail.InboundMailService inbound;
    private final com.jobocate.application.application.SubmittalDecisions decisions;

    public SubmittalController(
            SubmittalService service, com.jobocate.application.application.CandidateUpdateService updates,
            com.jobocate.application.mail.InboundMailService inbound,
            com.jobocate.application.application.SubmittalDecisions decisions) {
        this.decisions = decisions;
        this.service = service;
        this.updates = updates;
        this.inbound = inbound;
    }

    /** IATS-273: a waiting reply, call or recorded decision holds every chase and pause suggestion. */
    private List<SubmittalResponse> withReplies(List<SubmittalEntity> rows) {
        List<UUID> ids = rows.stream().map(SubmittalEntity::getId).toList();
        java.util.Set<UUID> waiting = inbound.replyWaiting(ids);
        java.util.Map<UUID, String> delivery = inbound.deliveries(ids);
        return rows.stream().map(s -> SubmittalResponse.from(s, waiting.contains(s.getId()), delivery.get(s.getId()))).toList();
    }

    /**
     * IATS-238: draft this week's status updates for candidates whose submittal is with a client.
     * Each draft waits in the Review queue; nothing reaches a candidate without a person's approval.
     */
    @PostMapping("/candidate-updates")
    public com.jobocate.application.application.CandidateUpdateService.Result draftCandidateUpdates(
            @RequestHeader(value = USER, required = false) UUID actor) {
        return updates.draftThisWeek(actor);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SubmittalResponse create(
            @RequestBody CreateRequest body,
            @RequestHeader(value = USER, required = false) UUID actor) {
        return SubmittalResponse.from(
                service.create(
                        new CreateCommand(
                                body.applicationId(),
                                body.clientId(),
                                body.channel(),
                                body.billRate(),
                                body.ownerUserId(),
                                Boolean.TRUE.equals(body.confirmResubmit()),
                                body.payRate()),
                        actor));
    }

    @GetMapping
    public List<SubmittalResponse> list(
            @RequestParam(name = "status", required = false) SubmittalStatus status,
            @RequestParam(name = "limit", defaultValue = "200") int limit) {
        return withReplies(service.list(status, limit));
    }

    @GetMapping("/{id}")
    public SubmittalResponse get(@PathVariable("id") UUID id) {
        return withReplies(List.of(service.get(id))).get(0);
    }

    @PostMapping("/{id}/approve")
    public SubmittalResponse approve(
            @PathVariable("id") UUID id,
            @RequestHeader(value = USER, required = false) UUID actor) {
        return SubmittalResponse.from(service.approve(id, actor));
    }

    @PostMapping("/{id}/client-update")
    public SubmittalResponse clientUpdate(
            @PathVariable("id") UUID id,
            @RequestBody ClientUpdateRequest body,
            @RequestHeader(value = USER, required = false) UUID actor) {
        return SubmittalResponse.from(
                decisions.recordUpdate(id, body.status(), body.passReason(), body.note(),
                        com.jobocate.application.application.SubmittalDecisions.Channel.other,
                        Boolean.TRUE.equals(body.question()), actor));
    }

    /** Why they passed, learned after the pass was recorded. */
    @PostMapping("/{id}/pass-reason")
    public SubmittalResponse passReason(
            @PathVariable("id") UUID id,
            @RequestBody PassReasonRequest body,
            @RequestHeader(value = USER, required = false) UUID actor) {
        return SubmittalResponse.from(service.explainPass(id, body.reason(), body.note(), actor));
    }

    @PostMapping("/{id}/withdraw")
    public SubmittalResponse withdraw(
            @PathVariable("id") UUID id,
            @RequestBody(required = false) WithdrawRequest body,
            @RequestHeader(value = USER, required = false) UUID actor) {
        return SubmittalResponse.from(
                service.withdraw(id, body != null ? body.reason() : null, actor));
    }

    public record CreateRequest(
            UUID applicationId,
            UUID clientId,
            String channel,
            BigDecimal billRate,
            UUID ownerUserId,
            Boolean confirmResubmit,
            BigDecimal payRate) {}

    /** {@code question}: the client asked for more information (an explicit flag, not read from the note). */
    public record ClientUpdateRequest(SubmittalStatus status, PassReason passReason, String note, Boolean question) {}

    public record PassReasonRequest(PassReason reason, String note) {}

    public record WithdrawRequest(String reason) {}

    public record SubmittalResponse(
            UUID id,
            UUID applicationId,
            UUID jobId,
            UUID candidateProfileId,
            UUID clientId,
            String channel,
            SubmittalStatus status,
            BigDecimal billRate,
            BigDecimal payRate,
            BigDecimal margin,
            boolean belowMarginFloor,
            UUID ownerUserId,
            UUID approvedByUserId,
            Instant submittedAt,
            Instant lastClientActivityAt,
            String latestNote,
            PassReason passReason,
            Instant createdAt,
            /** IATS-271: the times the client offered with an interview answer on their link. */
            String clientAvailability,
            /** IATS-273: a reply, call or decision is waiting: never chase or suggest a pause. */
            boolean replyWaiting,
            /** IATS-273: the newest email sent from Insyght: SENDING, SENT, FAILED or BOUNCED (null: none). */
            String mailDelivery,
            /** The newest email failed or bounced: never "sent and awaiting a reply", never chased. */
            boolean sendFailed) {
        static SubmittalResponse from(SubmittalEntity s) {
            return from(s, false, null);
        }

        static SubmittalResponse from(SubmittalEntity s, boolean replyWaiting, String mailDelivery) {
            BigDecimal margin = SubmittalService.margin(s.getBillRate(), s.getPayRate());
            return new SubmittalResponse(
                    s.getId(),
                    s.getApplicationId(),
                    s.getJobId(),
                    s.getCandidateProfileId(),
                    s.getClientId(),
                    s.getChannel(),
                    s.getStatus(),
                    s.getBillRate(),
                    s.getPayRate(),
                    margin,
                    margin != null && margin.compareTo(SubmittalService.MARGIN_FLOOR) < 0,
                    s.getOwnerUserId(),
                    s.getApprovedByUserId(),
                    s.getSubmittedAt(),
                    s.getLastClientActivityAt(),
                    s.getLatestNote(),
                    s.getPassReason(),
                    s.getCreatedAt(),
                    s.getClientAvailability(),
                    replyWaiting,
                    mailDelivery,
                    "FAILED".equals(mailDelivery) || "BOUNCED".equals(mailDelivery));
        }
    }
}

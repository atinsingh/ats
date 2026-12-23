package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.ApplicationEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationJpaRepository;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Submittals. Every read and write is scoped to the tenant from trusted auth. A submittal only
 * counts as sent once a person approves it, and nothing here sends anything to a client or VMS or
 * moves the application's stage.
 */
@Service
public class SubmittalService {

    static final int MAX_LIMIT = 500;
    public static final int MAX_NOTE = 280;
    static final int MAX_CHANNEL = 64;

    private final SubmittalJpaRepository submittals;
    private final ApplicationJpaRepository applications;

    private final ApplicationEventPublisher events;
    private final VmsOrderService vmsOrders;

    public SubmittalService(
            SubmittalJpaRepository submittals,
            ApplicationJpaRepository applications,
            ApplicationEventPublisher events,
            VmsOrderService vmsOrders) {
        this.submittals = submittals;
        this.applications = applications;
        this.events = events;
        this.vmsOrders = vmsOrders;
    }

    private void changed(SubmittalEntity s) {
        events.publishEvent(new SubmittalChanged(s.getTenantId(), s.getId()));
    }

    public record CreateCommand(
            UUID applicationId,
            UUID clientId,
            String channel,
            BigDecimal billRate,
            UUID ownerUserId,
            boolean confirmResubmit,
            BigDecimal payRate) {

        public CreateCommand(
                UUID applicationId, UUID clientId, String channel, BigDecimal billRate, UUID ownerUserId) {
            this(applicationId, clientId, channel, billRate, ownerUserId, false, null);
        }
    }

    /**
     * IATS-237: the lowest gross margin (share of bill) a firm usually accepts. A representative
     * setting until firm settings exist; below it the submittal is flagged for the approver, never
     * blocked.
     */
    public static final BigDecimal MARGIN_FLOOR = new BigDecimal("0.18");

    /** Gross margin as a share of bill, or null when either rate is missing or bill is zero. */
    public static BigDecimal margin(BigDecimal bill, BigDecimal pay) {
        if (bill == null || pay == null || bill.signum() == 0) return null;
        return bill.subtract(pay).divide(bill, 4, java.math.RoundingMode.HALF_UP);
    }

    /**
     * How long a submittal of a person to a client counts as the firm's claim on that person at
     * that client. Clients and VMS programs usually reject a second submittal of the same person
     * in this window, often from both firms, so a person must confirm before sending again.
     */
    static final Duration CLIENT_OWNERSHIP = Duration.ofDays(180);

    @Transactional
    public SubmittalEntity create(CreateCommand cmd, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        if (cmd.applicationId() == null) throw invalid("applicationId is required");
        if (cmd.billRate() != null && cmd.billRate().signum() < 0) {
            throw invalid("The bill rate cannot be negative");
        }
        if (cmd.payRate() != null && cmd.payRate().signum() < 0) {
            throw invalid("The pay rate cannot be negative");
        }
        if (cmd.billRate() != null && cmd.payRate() != null && cmd.payRate().compareTo(cmd.billRate()) > 0) {
            throw invalid("The pay rate is above the bill rate: this submittal would lose money");
        }
        String channel = blankToNull(cmd.channel());
        if (channel != null && channel.length() > MAX_CHANNEL) {
            throw invalid("The channel can be at most " + MAX_CHANNEL + " characters");
        }
        ApplicationEntity app =
                applications
                        .findByTenantIdAndId(tenant, cmd.applicationId())
                        .orElseThrow(
                                () ->
                                        new ApplicationException(
                                                ApplicationErrorCodes.APPLICATION_NOT_FOUND,
                                                HttpStatus.NOT_FOUND,
                                                "Application not found"));
        if (app.getStatus().isTerminal()) {
            throw conflict(
                    ApplicationErrorCodes.SUBMITTAL_INVALID_STATE,
                    "Cannot submit a " + app.getStatus() + " application");
        }
        if (submittals.existsByTenantIdAndApplicationIdAndStatusIn(
                tenant, app.getId(), SubmittalStatus.OPEN)) {
            throw conflict(
                    ApplicationErrorCodes.SUBMITTAL_DUPLICATE,
                    "This application already has an open submittal");
        }
        if (cmd.clientId() != null && !cmd.confirmResubmit()) {
            submittals
                    .findFirstByTenantIdAndCandidateProfileIdAndClientIdAndCreatedAtAfterAndStatusNotOrderByCreatedAtDesc(
                            tenant,
                            app.getCandidateProfileId(),
                            cmd.clientId(),
                            Instant.now().minus(CLIENT_OWNERSHIP),
                            SubmittalStatus.WITHDRAWN)
                    .ifPresent(
                            prior -> {
                                throw conflict(
                                        ApplicationErrorCodes.SUBMITTAL_ALREADY_WITH_CLIENT,
                                        "This person was submitted to this client on "
                                                + LocalDate.ofInstant(prior.getCreatedAt(), ZoneOffset.UTC)
                                                + ". Confirm before submitting them to the same client again.");
                            });
        }
        // IATS-247: the VMS program's own rules (closed, past due, rate cap, submittal limit).
        vmsOrders.checkNewSubmittal(tenant, app.getJobId(), cmd.billRate(), Instant.now());
        SubmittalEntity s =
                new SubmittalEntity(
                        UUID.randomUUID(),
                        tenant,
                        app.getId(),
                        app.getJobId(),
                        app.getCandidateProfileId());
        s.setClientId(cmd.clientId());
        if (channel != null) s.setChannel(channel);
        s.setBillRate(cmd.billRate());
        s.setPayRate(cmd.payRate());
        s.setOwnerUserId(cmd.ownerUserId() != null ? cmd.ownerUserId() : actorUserId);
        s.setCreatedByUserId(actorUserId);
        s.setUpdatedByUserId(actorUserId);
        return submittals.save(s);
    }

    /** Newest first, optionally one status. */
    @Transactional(readOnly = true)
    public List<SubmittalEntity> list(SubmittalStatus status, int limit) {
        UUID tenant = TenantContext.requireTenant();
        PageRequest page = PageRequest.of(0, Math.max(1, Math.min(limit, MAX_LIMIT)));
        return status == null
                ? submittals.findByTenantIdOrderByCreatedAtDesc(tenant, page)
                : submittals.findByTenantIdAndStatusOrderByCreatedAtDesc(tenant, status, page);
    }

    @Transactional(readOnly = true)
    public SubmittalEntity get(UUID id) {
        return load(id);
    }

    /** A person approves it, recording that they sent it to the client. */
    @Transactional
    public SubmittalEntity approve(UUID id, UUID personUserId) {
        if (personUserId == null) {
            throw invalid("A person must approve a submittal (X-Jobocate-User-Id)");
        }
        SubmittalEntity s = load(id);
        if (s.getStatus() != SubmittalStatus.AWAITING_APPROVAL) {
            throw conflict(
                    ApplicationErrorCodes.SUBMITTAL_INVALID_STATE,
                    "Only a submittal waiting for approval can be approved");
        }
        s.approve(personUserId, Instant.now());
        s.setUpdatedByUserId(personUserId);
        changed(s);
        return s;
    }

    /** Records what the client said and when. Only once it is with the client. */
    @Transactional
    public SubmittalEntity recordClientUpdate(
            UUID id, SubmittalStatus next, String note, UUID actorUserId) {
        return recordClientUpdate(id, next, null, note, actorUserId);
    }

    /** As above, with why they passed. A pass without a reason is kept as NOT_SAID. */
    @Transactional
    public SubmittalEntity recordClientUpdate(
            UUID id, SubmittalStatus next, PassReason reason, String note, UUID actorUserId) {
        String text = blankToNull(note);
        if (reason != null && next != SubmittalStatus.CLIENT_PASSED) {
            throw invalid("A reason goes only with a pass");
        }
        checkFit(reason, text);
        if (next == null && text == null) throw invalid("Give a status, a note, or both");
        if (next != null && !SubmittalStatus.CLIENT_SET.contains(next)) {
            throw invalid("A client reply cannot set " + next);
        }
        if (text != null && text.length() > MAX_NOTE) {
            throw invalid("The note can be at most " + MAX_NOTE + " characters");
        }
        SubmittalEntity s = load(id);
        if (s.getStatus() == SubmittalStatus.AWAITING_APPROVAL
                || !SubmittalStatus.OPEN.contains(s.getStatus())) {
            throw conflict(
                    ApplicationErrorCodes.SUBMITTAL_INVALID_STATE,
                    "Client updates apply only to a submittal that is with the client");
        }
        s.recordClientUpdate(next, reason, text, Instant.now());
        s.setUpdatedByUserId(actorUserId);
        changed(s);
        return s;
    }

    /** Adds or corrects why a client passed, for example after a call with them. */
    @Transactional
    public SubmittalEntity explainPass(UUID id, PassReason reason, String note, UUID actorUserId) {
        String text = blankToNull(note);
        if (reason == null) throw invalid("Choose why they passed");
        checkFit(reason, text);
        if (text != null && text.length() > MAX_NOTE) {
            throw invalid("The note can be at most " + MAX_NOTE + " characters");
        }
        SubmittalEntity s = load(id);
        if (s.getStatus() != SubmittalStatus.CLIENT_PASSED) {
            throw conflict(
                    ApplicationErrorCodes.SUBMITTAL_INVALID_STATE,
                    "Only a submittal the client passed on can have a reason");
        }
        s.explainPass(reason, text);
        s.setUpdatedByUserId(actorUserId);
        changed(s);
        return s;
    }

    /** "Fit" on its own gives the recruiter nothing to change. */
    private static void checkFit(PassReason reason, String text) {
        if (reason == PassReason.FIT && text == null) throw invalid("Write what did not fit");
    }

    /**
     * A client's answer through their shortlist link. The caller has checked the link may answer, so
     * this also replaces a pass made by mistake. The link is kept with it, so only that link can change it.
     */
    @Transactional
    SubmittalEntity recordLinkAnswer(
            UUID id, UUID linkId, SubmittalStatus next, PassReason reason, String note, String availability) {
        SubmittalEntity s = load(id);
        s.recordLinkAnswer(linkId, next, reason, note, Instant.now(), availability);
        s.setUpdatedByUserId(null);
        changed(s);
        return s;
    }

    @Transactional
    public SubmittalEntity withdraw(UUID id, String reason, UUID actorUserId) {
        String text = blankToNull(reason);
        if (text != null && text.length() > MAX_NOTE) {
            throw invalid("The reason can be at most " + MAX_NOTE + " characters");
        }
        SubmittalEntity s = load(id);
        if (!SubmittalStatus.OPEN.contains(s.getStatus())) {
            throw conflict(
                    ApplicationErrorCodes.SUBMITTAL_INVALID_STATE,
                    "This submittal is already closed");
        }
        s.withdraw(text);
        s.setUpdatedByUserId(actorUserId);
        changed(s);
        return s;
    }

    private SubmittalEntity load(UUID id) {
        return submittals
                .findByTenantIdAndId(TenantContext.requireTenant(), id)
                .orElseThrow(
                        () ->
                                new ApplicationException(
                                        ApplicationErrorCodes.SUBMITTAL_NOT_FOUND,
                                        HttpStatus.NOT_FOUND,
                                        "Submittal not found"));
    }

    private static ApplicationException conflict(String code, String message) {
        return new ApplicationException(code, HttpStatus.CONFLICT, message);
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(
                ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}

package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.ApplicationEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewStatus;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.application.infrastructure.persistence.InterviewJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Interviews and scorecards. Every read and write is scoped to the tenant from trusted auth.
 * Scheduling an interview never moves the application's stage; a person does that.
 */
@Service
public class InterviewService {

    static final Duration MAX_LENGTH = Duration.ofHours(8);
    static final Duration MAX_WINDOW = Duration.ofDays(31);
    static final Duration DEFAULT_LOOKBACK = Duration.ofHours(1);
    static final Duration DEFAULT_LOOKAHEAD = Duration.ofDays(7);
    private static final EnumSet<InterviewStatus> UPCOMING =
            EnumSet.of(InterviewStatus.SCHEDULED, InterviewStatus.RESCHEDULED);

    private final InterviewJpaRepository interviews;
    private final ApplicationJpaRepository applications;
    private final InterviewKitService kits;

    public InterviewService(
            InterviewJpaRepository interviews,
            ApplicationJpaRepository applications,
            InterviewKitService kits) {
        this.interviews = interviews;
        this.applications = applications;
        this.kits = kits;
    }

    public record ScheduleCommand(
            UUID applicationId,
            InterviewType type,
            Instant start,
            Instant end,
            String location,
            String meetingUrl,
            UUID kitId) {

        public ScheduleCommand(
                UUID applicationId,
                InterviewType type,
                Instant start,
                Instant end,
                String location,
                String meetingUrl) {
            this(applicationId, type, start, end, location, meetingUrl, null);
        }
    }

    @Transactional
    public InterviewEntity schedule(ScheduleCommand cmd, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        if (cmd.start() == null || cmd.end() == null || !cmd.end().isAfter(cmd.start())) {
            throw invalid("The end must be after the start");
        }
        if (Duration.between(cmd.start(), cmd.end()).compareTo(MAX_LENGTH) > 0) {
            throw invalid("An interview can be at most 8 hours long");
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
            throw new ApplicationException(
                    ApplicationErrorCodes.INTERVIEW_INVALID_STATE,
                    HttpStatus.CONFLICT,
                    "Cannot schedule an interview for a " + app.getStatus() + " application");
        }
        InterviewEntity entity =
                new InterviewEntity(
                        UUID.randomUUID(),
                        tenant,
                        app.getId(),
                        app.getJobId(),
                        cmd.type(),
                        cmd.start(),
                        cmd.end());
        entity.setLocation(blankToNull(cmd.location()));
        entity.setMeetingUrl(blankToNull(cmd.meetingUrl()));
        if (cmd.kitId() != null) {
            entity.setKitId(kits.requireUsableFor(cmd.kitId(), app.getJobId()).getId());
        }
        entity.setCreatedByUserId(actorUserId);
        entity.setUpdatedByUserId(actorUserId);
        return interviews.save(entity);
    }

    /** Scheduled and rescheduled interviews in a window, soonest first. */
    @Transactional(readOnly = true)
    public List<InterviewEntity> listUpcoming(Instant from, Instant to, int limit) {
        Instant now = Instant.now();
        Instant start = from != null ? from : now.minus(DEFAULT_LOOKBACK);
        Instant end = to != null ? to : start.plus(DEFAULT_LOOKAHEAD).plus(DEFAULT_LOOKBACK);
        if (!end.isAfter(start)) {
            throw invalid("'to' must be after 'from'");
        }
        if (Duration.between(start, end).compareTo(MAX_WINDOW) > 0) {
            throw invalid("The window can be at most 31 days");
        }
        return interviews.findByTenantIdAndStatusInAndScheduledStartBetweenOrderByScheduledStartAsc(
                TenantContext.requireTenant(),
                UPCOMING,
                start,
                end,
                PageRequest.of(0, Math.min(Math.max(limit, 1), 200)));
    }

    @Transactional(readOnly = true)
    public List<InterviewEntity> listForApplication(UUID applicationId) {
        return interviews.findByTenantIdAndApplicationIdOrderByScheduledStartAsc(
                TenantContext.requireTenant(), applicationId);
    }

    @Transactional
    public InterviewEntity cancel(UUID id, String reason, UUID actorUserId) {
        if (reason == null || reason.isBlank()) {
            throw invalid("A cancellation needs a reason");
        }
        InterviewEntity entity = load(id);
        if (!UPCOMING.contains(entity.getStatus())) {
            throw new ApplicationException(
                    ApplicationErrorCodes.INTERVIEW_INVALID_STATE,
                    HttpStatus.CONFLICT,
                    "Cannot cancel a " + entity.getStatus() + " interview");
        }
        entity.cancel(reason.trim());
        entity.setUpdatedByUserId(actorUserId);
        return interviews.save(entity);
    }

    /** Loads an interview of the caller's tenant, or 404. */
    @Transactional(readOnly = true)
    public InterviewEntity get(UUID id) {
        return load(id);
    }

    private InterviewEntity load(UUID id) {
        return interviews
                .findByTenantIdAndId(TenantContext.requireTenant(), id)
                .orElseThrow(
                        () ->
                                new ApplicationException(
                                        ApplicationErrorCodes.INTERVIEW_NOT_FOUND,
                                        HttpStatus.NOT_FOUND,
                                        "Interview not found"));
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(
                ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}

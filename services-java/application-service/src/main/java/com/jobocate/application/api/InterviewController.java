package com.jobocate.application.api;

import com.jobocate.application.application.InterviewService;
import com.jobocate.application.application.InterviewService.ScheduleCommand;
import com.jobocate.application.application.ScorecardService;
import com.jobocate.application.application.ScorecardService.AreaScore;
import com.jobocate.application.application.ScorecardService.FeedbackCommand;
import com.jobocate.application.application.ScorecardService.PanelStatus;
import com.jobocate.application.infrastructure.persistence.InterviewEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewStatus;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackEntity;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackEntity.Recommendation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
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

/** Interviews and scorecards. Recruiter roles only; see SecurityConfig. */
@RestController
@RequestMapping("/api/v1/interviews")
public class InterviewController {

    private final InterviewService service;
    private final ScorecardService scorecards;

    public InterviewController(InterviewService service, ScorecardService scorecards) {
        this.service = service;
        this.scorecards = scorecards;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public InterviewResponse schedule(
            @Valid @RequestBody ScheduleRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        return InterviewResponse.from(
                service.schedule(
                        new ScheduleCommand(
                                body.applicationId(),
                                body.type(),
                                body.scheduledStart(),
                                body.scheduledEnd(),
                                body.location(),
                                body.meetingUrl(),
                                body.kitId()),
                        actorUserId));
    }

    /** Upcoming interviews in a window, or every interview of one application. */
    @GetMapping
    public List<InterviewResponse> list(
            @RequestParam(value = "from", required = false) Instant from,
            @RequestParam(value = "to", required = false) Instant to,
            @RequestParam(value = "applicationId", required = false) UUID applicationId,
            @RequestParam(value = "limit", defaultValue = "100") int limit) {
        List<InterviewEntity> rows =
                applicationId != null
                        ? service.listForApplication(applicationId)
                        : service.listUpcoming(from, to, limit);
        return rows.stream().map(InterviewResponse::from).toList();
    }

    /** One interview, for its detail page. */
    @GetMapping("/{id}")
    public InterviewResponse get(@PathVariable("id") UUID id) {
        return InterviewResponse.from(service.get(id));
    }

    @PostMapping("/{id}/cancel")
    public InterviewResponse cancel(
            @PathVariable("id") UUID id,
            @RequestBody CancelRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        return InterviewResponse.from(service.cancel(id, body.reason(), actorUserId));
    }

    /** Submit the signed-in interviewer's scorecard. One per interviewer per interview. */
    @PostMapping("/{id}/feedback")
    @ResponseStatus(HttpStatus.CREATED)
    public FeedbackResponse submitFeedback(
            @PathVariable("id") UUID id, @RequestBody FeedbackRequest body) {
        return toResponse(
                scorecards.submit(
                        id,
                        new FeedbackCommand(
                                body.overallScore(),
                                body.recommendation(),
                                body.scores(),
                                body.summary())));
    }

    /** Scorecards; empty for a panel member who has not submitted their own yet. */
    @GetMapping("/{id}/feedback")
    public List<FeedbackResponse> listFeedback(@PathVariable("id") UUID id) {
        return scorecards.list(id).stream().map(this::toResponse).toList();
    }

    @GetMapping("/{id}/panel")
    public PanelStatus panel(@PathVariable("id") UUID id) {
        return scorecards.panelStatus(id);
    }

    @PutMapping("/{id}/panel")
    public PanelStatus setPanel(@PathVariable("id") UUID id, @RequestBody PanelRequest body) {
        return scorecards.setPanel(id, body.userIds());
    }

    /** Ended interviews where the signed-in user still owes a scorecard, oldest first. */
    @GetMapping("/scorecards-due")
    public List<InterviewResponse> due() {
        return scorecards.due().stream().map(InterviewResponse::from).toList();
    }

    /** Every round of one application side by side, per focus area. No totals or ranking. */
    @GetMapping("/debrief")
    public List<DebriefResponse> debrief(@RequestParam("applicationId") UUID applicationId) {
        return scorecards.debrief(applicationId).stream()
                .map(
                        r ->
                                new DebriefResponse(
                                        r.interviewId(),
                                        r.kitId(),
                                        r.kitName(),
                                        r.scheduledStart(),
                                        r.status(),
                                        r.interviewers(),
                                        r.guests(),
                                        r.hiddenUntilYouSubmit(),
                                        r.areas(),
                                        r.scorecards().stream().map(this::toResponse).toList()))
                .toList();
    }

    private FeedbackResponse toResponse(InterviewFeedbackEntity f) {
        return new FeedbackResponse(
                f.getId(),
                f.getInterviewId(),
                f.getApplicationId(),
                f.getInterviewerUserId(),
                f.getGuestLinkId(),
                f.getKitId(),
                f.getOverallScore() == null ? null : f.getOverallScore().intValue(),
                f.getRecommendation(),
                scorecards.scores(f),
                f.getSummary(),
                f.getSubmittedAt());
    }

    public record ScheduleRequest(
            @NotNull UUID applicationId,
            @NotNull InterviewType type,
            @NotNull Instant scheduledStart,
            @NotNull Instant scheduledEnd,
            String location,
            String meetingUrl,
            UUID kitId) {}

    public record CancelRequest(String reason) {}

    public record PanelRequest(List<UUID> userIds) {}

    public record DebriefResponse(
            UUID interviewId,
            UUID kitId,
            String kitName,
            Instant scheduledStart,
            InterviewStatus status,
            List<ScorecardService.PanelMember> interviewers,
            List<ScorecardService.DebriefGuest> guests,
            boolean hiddenUntilYouSubmit,
            List<ScorecardService.DebriefArea> areas,
            List<FeedbackResponse> scorecards) {}

    public record FeedbackRequest(
            Integer overallScore,
            Recommendation recommendation,
            List<AreaScore> scores,
            String summary) {}

    public record InterviewResponse(
            UUID id,
            UUID applicationId,
            UUID jobId,
            InterviewType type,
            InterviewStatus status,
            Instant scheduledStart,
            Instant scheduledEnd,
            String location,
            String meetingUrl,
            String cancellationReason,
            UUID kitId,
            Instant createdAt) {
        static InterviewResponse from(InterviewEntity e) {
            return new InterviewResponse(
                    e.getId(),
                    e.getApplicationId(),
                    e.getJobId(),
                    e.getType(),
                    e.getStatus(),
                    e.getScheduledStart(),
                    e.getScheduledEnd(),
                    e.getLocation(),
                    e.getMeetingUrl(),
                    e.getCancellationReason(),
                    e.getKitId(),
                    e.getCreatedAt());
        }
    }

    public record FeedbackResponse(
            UUID id,
            UUID interviewId,
            UUID applicationId,
            UUID interviewerUserId,
            UUID guestLinkId,
            UUID kitId,
            Integer overallScore,
            Recommendation recommendation,
            List<AreaScore> scores,
            String summary,
            Instant submittedAt) {}
}

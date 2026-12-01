package com.jobocate.application.api;

import com.jobocate.application.application.GuestInterviewerService;
import com.jobocate.application.application.GuestInterviewerService.GuestView;
import com.jobocate.application.application.InterviewKitService.FocusArea;
import com.jobocate.application.application.ScorecardService.AreaScore;
import com.jobocate.application.application.ScorecardService.FeedbackCommand;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewStatus;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackEntity.Recommendation;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Client interviewer side, called by the job portal's server with the internal token. The link
 * token travels in the body. The view holds only what a guest may see: the interview's time and
 * kit, and whether they have sent their scorecard. Never anyone else's scores.
 */
@RestController
@RequestMapping("/internal/v1/interview-guests")
public class InternalInterviewGuestController {

    private final GuestInterviewerService service;

    public InternalInterviewGuestController(GuestInterviewerService service) {
        this.service = service;
    }

    @PostMapping("/lookup")
    public GuestScorecardView lookup(@RequestBody TokenRequest body) {
        return GuestScorecardView.from(service.lookup(body.token()));
    }

    @PostMapping("/submit")
    public GuestScorecardView submit(@RequestBody SubmitRequest body) {
        return GuestScorecardView.from(
                service.submit(
                        body.token(),
                        new FeedbackCommand(body.overallScore(), body.recommendation(), body.scores(), body.summary())));
    }

    public record TokenRequest(String token) {}

    public record SubmitRequest(
            String token,
            Integer overallScore,
            Recommendation recommendation,
            List<AreaScore> scores,
            String summary) {}

    /** What the client interviewer sees. */
    public record GuestScorecardView(
            String guestName,
            UUID jobId,
            InterviewType type,
            InterviewStatus status,
            Instant scheduledStart,
            Instant scheduledEnd,
            String kitName,
            List<FocusArea> focusAreas,
            boolean submitted,
            boolean canSubmit) {
        static GuestScorecardView from(GuestView v) {
            return new GuestScorecardView(
                    v.guest().getGuestName(),
                    v.interview().getJobId(),
                    v.interview().getType(),
                    v.interview().getStatus(),
                    v.interview().getScheduledStart(),
                    v.interview().getScheduledEnd(),
                    v.kitName(),
                    v.focusAreas(),
                    v.submitted(),
                    v.canSubmit());
        }
    }
}

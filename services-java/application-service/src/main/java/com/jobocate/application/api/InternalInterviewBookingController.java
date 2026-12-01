package com.jobocate.application.api;

import com.jobocate.application.application.InterviewBookingService;
import com.jobocate.application.application.InterviewBookingService.LinkView;
import com.jobocate.application.infrastructure.persistence.InterviewBookingLinkEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Candidate side of self-scheduling, called by the job portal's server with the internal token
 * (browsers never call it). The booking token travels in the body, not the URL, so it stays out
 * of access logs. The response holds only what the candidate may see: no tenant, application or
 * interviewer ids.
 */
@RestController
@RequestMapping("/internal/v1/interview-bookings")
public class InternalInterviewBookingController {

    private final InterviewBookingService service;

    public InternalInterviewBookingController(InterviewBookingService service) {
        this.service = service;
    }

    @PostMapping("/lookup")
    public CandidateView lookup(@RequestBody TokenRequest body) {
        return CandidateView.from(service.lookup(body.token()));
    }

    @PostMapping("/book")
    public CandidateView book(@RequestBody BookRequest body) {
        return CandidateView.from(service.book(body.token(), body.start(), body.timeZone()));
    }

    @PostMapping("/decline")
    public CandidateView decline(@RequestBody DeclineRequest body) {
        return CandidateView.from(service.decline(body.token(), body.reason()));
    }

    public record TokenRequest(String token) {}

    public record BookRequest(String token, Instant start, String timeZone) {}

    public record DeclineRequest(String token, String reason) {}

    public record CandidateView(
            UUID jobId,
            InterviewType type,
            int durationMinutes,
            String location,
            InterviewBookingLinkEntity.Status status,
            Instant expiresAt,
            List<Instant> openSlots,
            Instant bookedStart,
            boolean canChange) {
        static CandidateView from(LinkView v) {
            InterviewBookingLinkEntity l = v.link();
            return new CandidateView(
                    l.getJobId(),
                    l.getInterviewType(),
                    l.getDurationMinutes(),
                    l.getLocation(),
                    l.getStatus(),
                    l.getExpiresAt(),
                    v.openSlots(),
                    v.bookedStart(),
                    v.canChange());
        }
    }
}

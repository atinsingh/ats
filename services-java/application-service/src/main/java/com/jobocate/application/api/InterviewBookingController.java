package com.jobocate.application.api;

import com.jobocate.application.application.InterviewBookingService;
import com.jobocate.application.application.InterviewBookingService.LinkView;
import com.jobocate.application.application.InterviewBookingService.OfferCommand;
import com.jobocate.application.application.InterviewBookingService.Offered;
import com.jobocate.application.infrastructure.persistence.InterviewBookingLinkEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Recruiter side of candidate self-scheduling. Recruiter roles only; see SecurityConfig. */
@RestController
@Validated
@RequestMapping("/api/v1/interview-bookings")
public class InterviewBookingController {

    private final InterviewBookingService service;

    public InterviewBookingController(InterviewBookingService service) {
        this.service = service;
    }

    /** Offers times on a new private link. The token is returned once and never again. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public OfferResponse offer(
            @RequestBody OfferRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        Offered o =
                service.offer(
                        new OfferCommand(
                                body.applicationId(),
                                body.type(),
                                body.durationMinutes(),
                                body.kitId(),
                                body.location(),
                                body.panelUserIds(),
                                body.slots(),
                                body.expiresInDays()),
                        actorUserId);
        return new OfferResponse(
                BookingLinkResponse.from(new LinkView(o.link(), o.slots(), null, false)), o.token());
    }

    @GetMapping
    public List<BookingLinkResponse> list(@RequestParam("applicationId") @NotNull UUID applicationId) {
        return service.listForApplication(applicationId).stream().map(BookingLinkResponse::from).toList();
    }

    @PostMapping("/{id}/withdraw")
    public BookingLinkResponse withdraw(
            @PathVariable("id") UUID id,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        return BookingLinkResponse.from(service.withdraw(id, actorUserId));
    }

    public record OfferRequest(
            UUID applicationId,
            InterviewType type,
            Integer durationMinutes,
            UUID kitId,
            String location,
            List<UUID> panelUserIds,
            List<Instant> slots,
            Integer expiresInDays) {}

    public record OfferResponse(BookingLinkResponse link, String token) {}

    public record BookingLinkResponse(
            UUID id,
            UUID applicationId,
            UUID jobId,
            UUID kitId,
            InterviewType type,
            int durationMinutes,
            String location,
            InterviewBookingLinkEntity.Status status,
            Instant expiresAt,
            List<Instant> openSlots,
            UUID interviewId,
            Instant bookedStart,
            String candidateTimeZone,
            Instant createdAt) {
        static BookingLinkResponse from(LinkView v) {
            InterviewBookingLinkEntity l = v.link();
            return new BookingLinkResponse(
                    l.getId(),
                    l.getApplicationId(),
                    l.getJobId(),
                    l.getKitId(),
                    l.getInterviewType(),
                    l.getDurationMinutes(),
                    l.getLocation(),
                    l.getStatus(),
                    l.getExpiresAt(),
                    v.openSlots(),
                    l.getInterviewId(),
                    v.bookedStart(),
                    l.getCandidateTimeZone(),
                    l.getCreatedAt());
        }
    }
}

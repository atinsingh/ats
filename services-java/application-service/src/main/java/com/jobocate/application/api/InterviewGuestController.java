package com.jobocate.application.api;

import com.jobocate.application.application.GuestInterviewerService;
import com.jobocate.application.application.GuestInterviewerService.Invited;
import com.jobocate.application.infrastructure.persistence.InterviewGuestLinkEntity;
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

/** Recruiters invite client interviewers to an interview. Recruiter roles only; see SecurityConfig. */
@RestController
@RequestMapping("/api/v1/interviews/{interviewId}/guests")
public class InterviewGuestController {

    private final GuestInterviewerService service;

    public InterviewGuestController(GuestInterviewerService service) {
        this.service = service;
    }

    /** Creates a client interviewer's link. The token is returned once and never again. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public InviteResponse invite(
            @PathVariable("interviewId") UUID interviewId,
            @RequestBody InviteRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        Invited i = service.invite(interviewId, body.name(), body.organization(), actorUserId);
        return new InviteResponse(GuestResponse.from(i.guest(), false), i.token());
    }

    @GetMapping
    public List<GuestResponse> list(@PathVariable("interviewId") UUID interviewId) {
        return service.list(interviewId).stream()
                .map(g -> GuestResponse.from(g, service.hasSubmitted(g)))
                .toList();
    }

    @PostMapping("/{guestId}/revoke")
    public GuestResponse revoke(
            @PathVariable("interviewId") UUID interviewId,
            @PathVariable("guestId") UUID guestId,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        InterviewGuestLinkEntity g = service.revoke(interviewId, guestId, actorUserId);
        return GuestResponse.from(g, service.hasSubmitted(g));
    }

    public record InviteRequest(String name, String organization) {}

    public record InviteResponse(GuestResponse guest, String token) {}

    public record GuestResponse(
            UUID id,
            UUID interviewId,
            String name,
            String organization,
            Instant expiresAt,
            Instant revokedAt,
            boolean submitted) {
        static GuestResponse from(InterviewGuestLinkEntity g, boolean submitted) {
            return new GuestResponse(
                    g.getId(),
                    g.getInterviewId(),
                    g.getGuestName(),
                    g.getGuestOrganization(),
                    g.getExpiresAt(),
                    g.getRevokedAt(),
                    submitted);
        }
    }
}

package com.jobocate.application.application;

import com.jobocate.application.application.InterviewKitService.FocusArea;
import com.jobocate.application.application.ScorecardService.FeedbackCommand;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.InterviewEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewStatus;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackEntity;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewGuestLinkEntity;
import com.jobocate.application.infrastructure.persistence.InterviewGuestLinkJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewKitEntity;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Client interviewers: a hiring manager at the firm's client scores an interview through a
 * private link, with no Insyght account. A guest sees the interview's time, type and kit, and
 * submits one scorecard; they never see anyone else's. The tenant on guest actions always comes
 * from the link row found by the token's hash.
 */
@Service
public class GuestInterviewerService {

    static final int MAX_GUESTS = 5;
    static final Duration OPEN_AFTER_END = Duration.ofDays(7);

    private final InterviewGuestLinkJpaRepository guests;
    private final InterviewFeedbackJpaRepository feedback;
    private final InterviewService interviews;
    private final InterviewKitService kits;
    private final ScorecardService scorecards;

    public GuestInterviewerService(
            InterviewGuestLinkJpaRepository guests,
            InterviewFeedbackJpaRepository feedback,
            InterviewService interviews,
            InterviewKitService kits,
            ScorecardService scorecards) {
        this.guests = guests;
        this.feedback = feedback;
        this.interviews = interviews;
        this.kits = kits;
        this.scorecards = scorecards;
    }

    public record Invited(InterviewGuestLinkEntity guest, String token) {}

    public record GuestView(
            InterviewGuestLinkEntity guest,
            InterviewEntity interview,
            String kitName,
            List<FocusArea> focusAreas,
            boolean submitted,
            boolean canSubmit) {}

    @Transactional
    public Invited invite(UUID interviewId, String name, String organization, UUID actorUserId) {
        InterviewEntity interview = interviews.get(interviewId);
        if (interview.getStatus() == InterviewStatus.CANCELLED) {
            throw closed("This interview was cancelled");
        }
        String n = trim(name);
        if (n == null || n.length() > 120) throw invalid("Give the client interviewer's name (at most 120 characters)");
        String org = trim(organization);
        if (org != null && org.length() > 120) throw invalid("The organisation can be at most 120 characters");
        long active =
                guests.findByTenantIdAndInterviewIdOrderByCreatedAtAsc(interview.getTenantId(), interview.getId())
                        .stream()
                        .filter(g -> g.getRevokedAt() == null)
                        .count();
        if (active >= MAX_GUESTS) throw invalid("An interview can have at most " + MAX_GUESTS + " client interviewers");
        String token = InterviewBookingService.newToken();
        InterviewGuestLinkEntity guest =
                new InterviewGuestLinkEntity(
                        UUID.randomUUID(),
                        interview.getTenantId(),
                        interview.getId(),
                        n,
                        org,
                        InterviewBookingService.hash(token),
                        interview.getScheduledEnd().plus(OPEN_AFTER_END));
        guest.setCreatedByUserId(actorUserId);
        guest.setUpdatedByUserId(actorUserId);
        return new Invited(guests.save(guest), token);
    }

    @Transactional(readOnly = true)
    public List<InterviewGuestLinkEntity> list(UUID interviewId) {
        InterviewEntity interview = interviews.get(interviewId);
        return guests.findByTenantIdAndInterviewIdOrderByCreatedAtAsc(interview.getTenantId(), interview.getId());
    }

    @Transactional(readOnly = true)
    public boolean hasSubmitted(InterviewGuestLinkEntity guest) {
        return feedback.existsByTenantIdAndGuestLinkId(guest.getTenantId(), guest.getId());
    }

    @Transactional
    public InterviewGuestLinkEntity revoke(UUID interviewId, UUID guestId, UUID actorUserId) {
        InterviewEntity interview = interviews.get(interviewId);
        InterviewGuestLinkEntity guest =
                guests.findByTenantIdAndIdAndInterviewId(interview.getTenantId(), guestId, interview.getId())
                        .orElseThrow(GuestInterviewerService::notFound);
        if (guest.getRevokedAt() == null) {
            guest.revoke(Instant.now());
            guest.setUpdatedByUserId(actorUserId);
            guests.save(guest);
        }
        return guest;
    }

    // ---- Guest side: the token is the only key, the tenant comes from the link row. ----

    @Transactional(readOnly = true)
    public GuestView lookup(String token) {
        InterviewGuestLinkEntity guest =
                guests.findByTokenHash(InterviewBookingService.hash(requireToken(token)))
                        .orElseThrow(GuestInterviewerService::notFound);
        return asTenant(guest.getTenantId(), () -> view(guest));
    }

    @Transactional
    public GuestView submit(String token, FeedbackCommand cmd) {
        InterviewGuestLinkEntity guest =
                guests.findForUpdateByTokenHash(InterviewBookingService.hash(requireToken(token)))
                        .orElseThrow(GuestInterviewerService::notFound);
        return asTenant(guest.getTenantId(), () -> {
            GuestView v = view(guest);
            if (v.submitted()) {
                throw new ApplicationException(
                        ApplicationErrorCodes.SCORECARD_DUPLICATE,
                        HttpStatus.CONFLICT,
                        "You already sent your scorecard for this interview");
            }
            if (!v.canSubmit()) {
                throw closed(
                        v.interview().getScheduledStart().isAfter(Instant.now())
                                ? "You can send your scorecard once the interview has started"
                                : "This link is closed. Contact the recruiter.");
            }
            InterviewFeedbackEntity row = scorecards.build(v.interview(), cmd, null);
            row.setGuestLinkId(guest.getId());
            feedback.save(row);
            return view(guest);
        });
    }

    private GuestView view(InterviewGuestLinkEntity guest) {
        InterviewEntity interview = interviews.get(guest.getInterviewId());
        InterviewKitEntity kit = interview.getKitId() == null ? null : kits.get(interview.getKitId());
        boolean submitted = hasSubmitted(guest);
        Instant now = Instant.now();
        boolean open =
                guest.getRevokedAt() == null
                        && guest.getExpiresAt().isAfter(now)
                        && interview.getStatus() != InterviewStatus.CANCELLED;
        boolean canSubmit = open && !submitted && !interview.getScheduledStart().isAfter(now);
        return new GuestView(
                guest,
                interview,
                kit == null ? null : kit.getName(),
                kit == null ? List.of() : kits.focusAreas(kit),
                submitted,
                canSubmit);
    }

    private static <T> T asTenant(UUID tenant, Supplier<T> work) {
        UUID previous = TenantContext.currentTenantOrNull();
        try {
            TenantContext.setCurrentTenant(tenant);
            return work.get();
        } finally {
            if (previous == null) TenantContext.clear();
            else TenantContext.setCurrentTenant(previous);
        }
    }

    private static String requireToken(String token) {
        if (token == null || token.isBlank() || token.length() > 100) throw notFound();
        return token.trim();
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static ApplicationException notFound() {
        return new ApplicationException(
                ApplicationErrorCodes.GUEST_LINK_NOT_FOUND, HttpStatus.NOT_FOUND, "This link is not valid");
    }

    private static ApplicationException closed(String message) {
        return new ApplicationException(ApplicationErrorCodes.GUEST_LINK_CLOSED, HttpStatus.CONFLICT, message);
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(
                ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}

package com.jobocate.application.application;

import com.jobocate.application.application.InterviewService.ScheduleCommand;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.ApplicationEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewBookingLinkEntity;
import com.jobocate.application.infrastructure.persistence.InterviewBookingLinkEntity.Status;
import com.jobocate.application.infrastructure.persistence.InterviewBookingLinkJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewBookingSlotEntity;
import com.jobocate.application.infrastructure.persistence.InterviewBookingSlotJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewStatus;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.application.infrastructure.persistence.InterviewKitEntity;
import com.jobocate.platform.tenant.TenantContext;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Candidate self-scheduling. A recruiter offers slots on a private link; the candidate books,
 * reschedules or declines through it. The tenant on candidate actions always comes from the link
 * row found by the token's hash. Booking creates an ordinary interview and never moves the
 * application's stage.
 */
@Service
public class InterviewBookingService {

    static final int MAX_SLOTS = 20;
    static final Duration MIN_NOTICE = Duration.ofHours(2);
    static final Duration RESCHEDULE_NOTICE = Duration.ofHours(12);
    static final Duration MAX_HORIZON = Duration.ofDays(60);
    static final int DEFAULT_EXPIRY_DAYS = 14;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final InterviewBookingLinkJpaRepository links;
    private final InterviewBookingSlotJpaRepository slots;
    private final ApplicationJpaRepository applications;
    private final InterviewService interviews;
    private final InterviewKitService kits;
    private final ScorecardService scorecards;
    private final Clock clock;

    public InterviewBookingService(
            InterviewBookingLinkJpaRepository links,
            InterviewBookingSlotJpaRepository slots,
            ApplicationJpaRepository applications,
            InterviewService interviews,
            InterviewKitService kits,
            ScorecardService scorecards) {
        this.links = links;
        this.slots = slots;
        this.applications = applications;
        this.interviews = interviews;
        this.kits = kits;
        this.scorecards = scorecards;
        this.clock = Clock.systemUTC();
    }

    public record OfferCommand(
            UUID applicationId,
            InterviewType type,
            Integer durationMinutes,
            UUID kitId,
            String location,
            List<UUID> panelUserIds,
            List<Instant> slotStarts,
            Integer expiresInDays) {}

    /** The new link and its token. The token is shown once and only its hash is stored. */
    public record Offered(InterviewBookingLinkEntity link, List<Instant> slots, String token) {}

    public record LinkView(InterviewBookingLinkEntity link, List<Instant> openSlots, Instant bookedStart, boolean canChange) {}

    @Transactional
    public Offered offer(OfferCommand cmd, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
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
                    "Cannot offer interview times for a " + app.getStatus() + " application");
        }
        InterviewKitEntity kit =
                cmd.kitId() == null ? null : kits.requireUsableFor(cmd.kitId(), app.getJobId());
        InterviewType type =
                cmd.type() != null ? cmd.type() : kit != null ? kit.getInterviewType() : null;
        if (type == null) throw invalid("Choose the interview type");
        int duration =
                cmd.durationMinutes() != null
                        ? cmd.durationMinutes()
                        : kit != null ? kit.getDurationMinutes() : 45;
        if (duration < 10 || duration > 480) {
            throw invalid("An interview lasts from 10 to 480 minutes");
        }
        Instant now = clock.instant();
        TreeSet<Instant> starts = new TreeSet<>();
        for (Instant s : cmd.slotStarts() == null ? List.<Instant>of() : cmd.slotStarts()) {
            if (s == null) throw invalid("A time slot is empty");
            Instant start = s.truncatedTo(ChronoUnit.MINUTES);
            if (start.isBefore(now.plus(MIN_NOTICE))) {
                throw invalid("Offer times at least 2 hours from now");
            }
            if (start.isAfter(now.plus(MAX_HORIZON))) {
                throw invalid("Offer times within the next 60 days");
            }
            starts.add(start);
        }
        if (starts.isEmpty()) throw invalid("Offer at least one time");
        if (starts.size() > MAX_SLOTS) throw invalid("Offer at most " + MAX_SLOTS + " times");
        Set<UUID> panel = new LinkedHashSet<>();
        if (cmd.panelUserIds() != null) {
            for (UUID u : cmd.panelUserIds()) {
                if (u == null) throw invalid("A panel member is missing their user id");
                panel.add(u);
            }
        }
        if (panel.size() > ScorecardService.MAX_PANEL) {
            throw invalid("A panel can have at most " + ScorecardService.MAX_PANEL + " interviewers");
        }
        int days = cmd.expiresInDays() == null ? DEFAULT_EXPIRY_DAYS : cmd.expiresInDays();
        if (days < 1 || days > 30) throw invalid("A link stays open for 1 to 30 days");
        Instant expires = now.plus(Duration.ofDays(days));
        if (starts.last().isBefore(expires)) expires = starts.last();

        String token = newToken();
        InterviewBookingLinkEntity link =
                new InterviewBookingLinkEntity(UUID.randomUUID(), tenant, app.getId(), app.getJobId(), hash(token));
        link.setKitId(kit == null ? null : kit.getId());
        link.setInterviewType(type);
        link.setDurationMinutes(duration);
        link.setLocation(trim(cmd.location()));
        link.setPanelUserIds(panel.isEmpty() ? null : panel.stream().map(UUID::toString).collect(Collectors.joining(",")));
        link.setExpiresAt(expires);
        link.setCreatedByUserId(actorUserId);
        link.setUpdatedByUserId(actorUserId);
        links.save(link);
        for (Instant s : starts) {
            slots.save(new InterviewBookingSlotEntity(UUID.randomUUID(), link.getId(), tenant, s));
        }
        return new Offered(link, List.copyOf(starts), token);
    }

    @Transactional(readOnly = true)
    public List<LinkView> listForApplication(UUID applicationId) {
        return links.findByTenantIdAndApplicationIdOrderByCreatedAtDesc(
                        TenantContext.requireTenant(), applicationId)
                .stream()
                .map(this::view)
                .toList();
    }

    /** The recruiter withdraws a link. A booked interview is cancelled with it. */
    @Transactional
    public LinkView withdraw(UUID id, UUID actorUserId) {
        InterviewBookingLinkEntity link =
                links.findByTenantIdAndId(TenantContext.requireTenant(), id)
                        .orElseThrow(InterviewBookingService::notFound);
        if (link.getStatus() == Status.DECLINED || link.getStatus() == Status.WITHDRAWN) {
            throw closed("This link is already closed");
        }
        cancelBooked(link, "Interview times withdrawn by the recruiter", actorUserId);
        link.setStatus(Status.WITHDRAWN);
        link.setUpdatedByUserId(actorUserId);
        return view(links.save(link));
    }

    // ---- Candidate side: the token is the only key, the tenant comes from the link row. ----

    @Transactional(readOnly = true)
    public LinkView lookup(String token) {
        return view(links.findByTokenHash(hash(requireToken(token))).orElseThrow(InterviewBookingService::notFound));
    }

    /** Books a slot, or moves an existing booking to another slot (up to 12 hours before). */
    @Transactional
    public LinkView book(String token, Instant slotStart, String timeZone) {
        InterviewBookingLinkEntity link =
                links.findForUpdateByTokenHash(hash(requireToken(token)))
                        .orElseThrow(InterviewBookingService::notFound);
        return asTenant(link.getTenantId(), () -> {
            LinkView current = view(link);
            if (link.getStatus() != Status.OPEN && link.getStatus() != Status.BOOKED) {
                throw closed("This link is closed. Contact your recruiter for new times.");
            }
            if (link.getStatus() == Status.OPEN && expired(link)) {
                throw closed("These interview times have expired. Contact your recruiter for new times.");
            }
            if (link.getStatus() == Status.BOOKED && !current.canChange()) {
                throw closed("Your interview is less than 12 hours away. Contact your recruiter to change it.");
            }
            Instant start = slotStart == null ? null : slotStart.truncatedTo(ChronoUnit.MINUTES);
            if (start == null || !current.openSlots().contains(start)) {
                throw new ApplicationException(
                        ApplicationErrorCodes.BOOKING_SLOT_UNAVAILABLE,
                        HttpStatus.CONFLICT,
                        "That time is no longer available");
            }
            String zone = checkZone(timeZone);
            cancelBooked(link, "Candidate moved the interview to another time", null);
            InterviewEntity interview =
                    interviews.schedule(
                            new ScheduleCommand(
                                    link.getApplicationId(),
                                    link.getInterviewType(),
                                    start,
                                    start.plus(Duration.ofMinutes(link.getDurationMinutes())),
                                    link.getLocation(),
                                    null,
                                    link.getKitId()),
                            link.getCreatedByUserId());
            if (link.getPanelUserIds() != null) {
                List<UUID> panel = new ArrayList<>();
                for (String s : link.getPanelUserIds().split(",")) panel.add(UUID.fromString(s));
                scorecards.setPanel(interview.getId(), panel);
            }
            link.setInterviewId(interview.getId());
            link.setStatus(Status.BOOKED);
            link.setBookedAt(clock.instant());
            if (zone != null) link.setCandidateTimeZone(zone);
            return view(links.save(link));
        });
    }

    /** The candidate declines: a booked interview is cancelled and the link closes. */
    @Transactional
    public LinkView decline(String token, String reason) {
        InterviewBookingLinkEntity link =
                links.findForUpdateByTokenHash(hash(requireToken(token)))
                        .orElseThrow(InterviewBookingService::notFound);
        return asTenant(link.getTenantId(), () -> {
            if (link.getStatus() != Status.OPEN && link.getStatus() != Status.BOOKED) {
                throw closed("This link is already closed");
            }
            String why = trim(reason);
            if (why != null && why.length() > 500) why = why.substring(0, 500);
            cancelBooked(link, why == null ? "Candidate declined" : "Candidate declined: " + why, null);
            link.setStatus(Status.DECLINED);
            return view(links.save(link));
        });
    }

    private void cancelBooked(InterviewBookingLinkEntity link, String reason, UUID actor) {
        if (link.getStatus() != Status.BOOKED || link.getInterviewId() == null) return;
        InterviewEntity booked = interviews.get(link.getInterviewId());
        if (booked.getStatus() == InterviewStatus.SCHEDULED || booked.getStatus() == InterviewStatus.RESCHEDULED) {
            interviews.cancel(booked.getId(), reason, actor);
        }
    }

    private LinkView view(InterviewBookingLinkEntity link) {
        Instant now = clock.instant();
        Instant bookedStart = null;
        if (link.getStatus() == Status.BOOKED && link.getInterviewId() != null) {
            UUID previous = TenantContext.currentTenantOrNull();
            try {
                TenantContext.setCurrentTenant(link.getTenantId());
                bookedStart = interviews.get(link.getInterviewId()).getScheduledStart();
            } finally {
                restore(previous);
            }
        }
        boolean open = link.getStatus() == Status.OPEN && !expired(link);
        boolean canChange =
                link.getStatus() == Status.BOOKED
                        && bookedStart != null
                        && bookedStart.isAfter(now.plus(RESCHEDULE_NOTICE));
        final Instant taken = bookedStart;
        List<Instant> openSlots =
                open || canChange
                        ? slots.findByLinkIdOrderByStartsAtAsc(link.getId()).stream()
                                .map(InterviewBookingSlotEntity::getStartsAt)
                                .filter(s -> s.isAfter(now.plus(MIN_NOTICE)))
                                .filter(s -> !s.equals(taken))
                                .toList()
                        : List.of();
        return new LinkView(link, openSlots, bookedStart, canChange);
    }

    private boolean expired(InterviewBookingLinkEntity link) {
        return !link.getExpiresAt().isAfter(clock.instant());
    }

    private static <T> T asTenant(UUID tenant, java.util.function.Supplier<T> work) {
        UUID previous = TenantContext.currentTenantOrNull();
        try {
            TenantContext.setCurrentTenant(tenant);
            return work.get();
        } finally {
            restore(previous);
        }
    }

    private static void restore(UUID previous) {
        if (previous == null) TenantContext.clear();
        else TenantContext.setCurrentTenant(previous);
    }

    private static String checkZone(String timeZone) {
        String z = trim(timeZone);
        if (z == null) return null;
        try {
            return ZoneId.of(z).getId();
        } catch (Exception e) {
            throw invalid("Unknown time zone");
        }
    }

    private static String requireToken(String token) {
        if (token == null || token.isBlank() || token.length() > 100) throw notFound();
        return token.trim();
    }

    static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            return HexFormat.of()
                    .formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static ApplicationException notFound() {
        return new ApplicationException(
                ApplicationErrorCodes.BOOKING_LINK_NOT_FOUND, HttpStatus.NOT_FOUND, "This link is not valid");
    }

    private static ApplicationException closed(String message) {
        return new ApplicationException(ApplicationErrorCodes.BOOKING_LINK_CLOSED, HttpStatus.CONFLICT, message);
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(
                ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}

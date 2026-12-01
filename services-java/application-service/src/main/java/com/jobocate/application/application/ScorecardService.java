package com.jobocate.application.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.InterviewKitService.FocusArea;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.InterviewEntity;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewStatus;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackEntity;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackEntity.Recommendation;
import com.jobocate.application.infrastructure.persistence.InterviewFeedbackJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewGuestLinkEntity;
import com.jobocate.application.infrastructure.persistence.InterviewGuestLinkJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewInterviewerEntity;
import com.jobocate.application.infrastructure.persistence.InterviewInterviewerJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewJpaRepository;
import com.jobocate.application.infrastructure.persistence.InterviewKitEntity;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Interview panels, scorecards and the debrief. The interviewer is always the signed-in user,
 * never a value from the request body. A panel member sees colleagues' scorecards for an
 * interview only after submitting their own, so impressions stay independent. Scorecards hold
 * people's judgements; nothing here moves or rejects an application.
 */
@Service
public class ScorecardService {

    static final int MAX_PANEL = 10;
    static final int MAX_NOTE = 2000;

    private final InterviewService interviews;
    private final InterviewJpaRepository interviewRows;
    private final InterviewInterviewerJpaRepository panel;
    private final InterviewFeedbackJpaRepository feedback;
    private final InterviewKitService kits;
    private final InterviewGuestLinkJpaRepository guests;
    private final ObjectMapper json;

    public ScorecardService(
            InterviewService interviews,
            InterviewJpaRepository interviewRows,
            InterviewInterviewerJpaRepository panel,
            InterviewFeedbackJpaRepository feedback,
            InterviewKitService kits,
            InterviewGuestLinkJpaRepository guests,
            ObjectMapper json) {
        this.guests = guests;
        this.interviews = interviews;
        this.interviewRows = interviewRows;
        this.panel = panel;
        this.feedback = feedback;
        this.kits = kits;
        this.json = json;
    }

    /** One score. With a kit: area is the focus area key and score is 1 to 4, or null if not assessed. */
    public record AreaScore(String area, Integer score, String note) {}

    public record FeedbackCommand(
            Integer overallScore,
            Recommendation recommendation,
            List<AreaScore> scores,
            String summary) {}

    public record PanelMember(UUID userId, boolean submitted) {}

    /** Panel state for one interview, as the caller may see it. */
    public record PanelStatus(
            UUID interviewId, List<PanelMember> interviewers, boolean hiddenUntilYouSubmit) {}

    /** Replaces an interview's panel. An empty list removes it. */
    @Transactional
    public PanelStatus setPanel(UUID interviewId, List<UUID> userIds) {
        InterviewEntity interview = interviews.get(interviewId);
        Set<UUID> unique = new LinkedHashSet<>();
        if (userIds != null) {
            for (UUID u : userIds) {
                if (u == null) throw invalid("A panel member is missing their user id");
                unique.add(u);
            }
        }
        if (unique.size() > MAX_PANEL) {
            throw invalid("A panel can have at most " + MAX_PANEL + " interviewers");
        }
        UUID tenant = interview.getTenantId();
        panel.deleteByTenantIdAndInterviewId(tenant, interview.getId());
        panel.flush();
        for (UUID u : unique) {
            panel.save(new InterviewInterviewerEntity(UUID.randomUUID(), tenant, interview.getId(), u));
        }
        return status(interview);
    }

    @Transactional(readOnly = true)
    public PanelStatus panelStatus(UUID interviewId) {
        return status(interviews.get(interviewId));
    }

    @Transactional
    public InterviewFeedbackEntity submit(UUID interviewId, FeedbackCommand cmd) {
        UUID me = UserContext.currentUserOrNull();
        if (me == null) {
            throw invalid("A scorecard needs a signed-in interviewer");
        }
        InterviewEntity interview = interviews.get(interviewId);
        UUID tenant = interview.getTenantId();
        Set<UUID> members = members(tenant, interview.getId());
        if (!members.isEmpty() && !members.contains(me)) {
            throw new ApplicationException(
                    ApplicationErrorCodes.INTERVIEW_NOT_ON_PANEL,
                    HttpStatus.FORBIDDEN,
                    "Only the interview's panel can submit scorecards");
        }
        if (feedback.existsByTenantIdAndInterviewIdAndInterviewerUserId(tenant, interview.getId(), me)) {
            throw new ApplicationException(
                    ApplicationErrorCodes.SCORECARD_DUPLICATE,
                    HttpStatus.CONFLICT,
                    "You already submitted a scorecard for this interview");
        }
        return feedback.save(build(interview, cmd, me));
    }

    /**
     * Validates a scorecard against the interview (and its kit) and returns the unsaved row. The
     * caller sets who wrote it: a signed-in user, or a client interviewer's guest link.
     */
    InterviewFeedbackEntity build(InterviewEntity interview, FeedbackCommand cmd, UUID userId) {
        if (interview.getStatus() == InterviewStatus.CANCELLED) {
            throw new ApplicationException(
                    ApplicationErrorCodes.INTERVIEW_INVALID_STATE,
                    HttpStatus.CONFLICT,
                    "Cannot score a cancelled interview");
        }
        if (cmd.overallScore() != null && (cmd.overallScore() < 1 || cmd.overallScore() > 5)) {
            throw invalid("The overall score must be from 1 to 5");
        }
        List<AreaScore> scores =
                interview.getKitId() != null
                        ? checkAgainstKit(kits.get(interview.getKitId()), cmd.scores())
                        : checkFreeform(cmd.scores());
        String summary = trim(cmd.summary());
        if (summary != null && summary.length() > MAX_NOTE) {
            throw invalid("The summary can be at most " + MAX_NOTE + " characters");
        }
        String structured;
        try {
            structured = json.writeValueAsString(Map.of("scores", scores));
        } catch (JsonProcessingException e) {
            throw invalid("Could not read the scores");
        }
        InterviewFeedbackEntity row =
                new InterviewFeedbackEntity(
                        UUID.randomUUID(),
                        interview.getId(),
                        interview.getApplicationId(),
                        interview.getTenantId(),
                        userId,
                        cmd.overallScore() == null ? null : cmd.overallScore().shortValue(),
                        cmd.recommendation(),
                        structured,
                        summary);
        row.setKitId(interview.getKitId());
        return row;
    }

    /**
     * Scorecards for an interview. A panel member who has not submitted yet sees none of their
     * colleagues' (the status call says how many are waiting).
     */
    @Transactional(readOnly = true)
    public List<InterviewFeedbackEntity> list(UUID interviewId) {
        InterviewEntity interview = interviews.get(interviewId);
        List<InterviewFeedbackEntity> rows =
                feedback.findByTenantIdAndInterviewIdOrderBySubmittedAtAsc(
                        interview.getTenantId(), interview.getId());
        return hiddenFor(UserContext.currentUserOrNull(), members(interview.getTenantId(), interview.getId()), rows)
                ? List.of()
                : rows;
    }

    /** Interviews that have ended, where the caller is on the panel and has not submitted. */
    @Transactional(readOnly = true)
    public List<InterviewEntity> due() {
        UUID me = UserContext.currentUserOrNull();
        if (me == null) return List.of();
        UUID tenant = TenantContext.requireTenant();
        Set<UUID> ids =
                panel.findByTenantIdAndUserId(tenant, me).stream()
                        .map(InterviewInterviewerEntity::getInterviewId)
                        .collect(Collectors.toSet());
        if (ids.isEmpty()) return List.of();
        Instant now = Instant.now();
        return interviewRows.findByTenantIdAndIdIn(tenant, ids).stream()
                .filter(i -> i.getStatus() != InterviewStatus.CANCELLED)
                .filter(i -> i.getScheduledEnd().isBefore(now))
                .filter(i -> !feedback.existsByTenantIdAndInterviewIdAndInterviewerUserId(tenant, i.getId(), me))
                .sorted(Comparator.comparing(InterviewEntity::getScheduledEnd))
                .toList();
    }

    public record DebriefScore(UUID interviewerUserId, UUID guestLinkId, Integer score, String note) {}

    public record DebriefArea(String key, String name, List<DebriefScore> scores) {}

    /** A client interviewer on a round, by name; never their email. */
    public record DebriefGuest(UUID guestLinkId, String name, String organization, boolean submitted) {}

    public record DebriefRound(
            UUID interviewId,
            UUID kitId,
            String kitName,
            Instant scheduledStart,
            InterviewStatus status,
            List<PanelMember> interviewers,
            List<DebriefGuest> guests,
            boolean hiddenUntilYouSubmit,
            List<DebriefArea> areas,
            List<InterviewFeedbackEntity> scorecards) {}

    /**
     * Every round of an application side by side: per focus area, each interviewer's score and
     * evidence. Rounds the caller still owes a scorecard for are hidden. No totals or ranking:
     * the people in the debrief decide.
     */
    @Transactional(readOnly = true)
    public List<DebriefRound> debrief(UUID applicationId) {
        UUID tenant = TenantContext.requireTenant();
        UUID me = UserContext.currentUserOrNull();
        List<InterviewEntity> rounds = interviews.listForApplication(applicationId);
        if (rounds.isEmpty()) return List.of();
        Map<UUID, List<InterviewFeedbackEntity>> byInterview = new HashMap<>();
        for (InterviewFeedbackEntity f :
                feedback.findByTenantIdAndApplicationIdOrderBySubmittedAtAsc(tenant, applicationId)) {
            byInterview.computeIfAbsent(f.getInterviewId(), k -> new ArrayList<>()).add(f);
        }
        Map<UUID, Set<UUID>> panels = new HashMap<>();
        for (InterviewInterviewerEntity m :
                panel.findByTenantIdAndInterviewIdIn(
                        tenant, rounds.stream().map(InterviewEntity::getId).toList())) {
            panels.computeIfAbsent(m.getInterviewId(), k -> new LinkedHashSet<>()).add(m.getUserId());
        }
        List<DebriefRound> out = new ArrayList<>();
        for (InterviewEntity round : rounds) {
            List<InterviewFeedbackEntity> cards = byInterview.getOrDefault(round.getId(), List.of());
            Set<UUID> members = panels.getOrDefault(round.getId(), Set.of());
            boolean hidden = hiddenFor(me, members, cards);
            List<InterviewFeedbackEntity> visible = hidden ? List.of() : cards;
            InterviewKitEntity kit = round.getKitId() == null ? null : kits.get(round.getKitId());
            out.add(
                    new DebriefRound(
                            round.getId(),
                            round.getKitId(),
                            kit == null ? null : kit.getName(),
                            round.getScheduledStart(),
                            round.getStatus(),
                            panelMembers(members, cards),
                            guestsOf(tenant, round.getId(), cards),
                            hidden,
                            kit == null ? List.of() : areas(kit, visible),
                            visible));
        }
        return out;
    }

    public List<AreaScore> scores(InterviewFeedbackEntity f) {
        try {
            Map<String, List<AreaScore>> parsed =
                    json.readValue(f.getStructured(), new TypeReference<>() {});
            return parsed.getOrDefault("scores", List.of());
        } catch (Exception e) {
            return List.of();
        }
    }

    private List<DebriefArea> areas(InterviewKitEntity kit, List<InterviewFeedbackEntity> cards) {
        List<DebriefArea> out = new ArrayList<>();
        for (FocusArea a : kits.focusAreas(kit)) {
            List<DebriefScore> scores = new ArrayList<>();
            for (InterviewFeedbackEntity card : cards) {
                if (!kit.getId().equals(card.getKitId())) continue;
                for (AreaScore s : scores(card)) {
                    if (a.key().equals(s.area())) {
                        scores.add(new DebriefScore(card.getInterviewerUserId(), card.getGuestLinkId(), s.score(), s.note()));
                    }
                }
            }
            out.add(new DebriefArea(a.key(), a.name(), scores));
        }
        return out;
    }

    private List<DebriefGuest> guestsOf(UUID tenant, UUID interviewId, List<InterviewFeedbackEntity> cards) {
        Set<UUID> submitted =
                cards.stream()
                        .map(InterviewFeedbackEntity::getGuestLinkId)
                        .filter(java.util.Objects::nonNull)
                        .collect(Collectors.toSet());
        List<DebriefGuest> out = new ArrayList<>();
        for (InterviewGuestLinkEntity g : guests.findByTenantIdAndInterviewIdOrderByCreatedAtAsc(tenant, interviewId)) {
            if (g.getRevokedAt() != null && !submitted.contains(g.getId())) continue;
            out.add(new DebriefGuest(g.getId(), g.getGuestName(), g.getGuestOrganization(), submitted.contains(g.getId())));
        }
        return out;
    }

    private PanelStatus status(InterviewEntity interview) {
        Set<UUID> members = members(interview.getTenantId(), interview.getId());
        List<InterviewFeedbackEntity> cards =
                feedback.findByTenantIdAndInterviewIdOrderBySubmittedAtAsc(
                        interview.getTenantId(), interview.getId());
        return new PanelStatus(
                interview.getId(),
                panelMembers(members, cards),
                hiddenFor(UserContext.currentUserOrNull(), members, cards));
    }

    private static List<PanelMember> panelMembers(Set<UUID> members, List<InterviewFeedbackEntity> cards) {
        Set<UUID> submitted =
                cards.stream().map(InterviewFeedbackEntity::getInterviewerUserId).collect(Collectors.toSet());
        return members.stream().map(u -> new PanelMember(u, submitted.contains(u))).toList();
    }

    /** True when the caller is on the panel and has not submitted their own scorecard yet. */
    private static boolean hiddenFor(UUID me, Set<UUID> members, List<InterviewFeedbackEntity> cards) {
        if (me == null || !members.contains(me)) return false;
        return cards.stream().noneMatch(c -> me.equals(c.getInterviewerUserId()));
    }

    private Set<UUID> members(UUID tenant, UUID interviewId) {
        Set<UUID> out = new LinkedHashSet<>();
        for (InterviewInterviewerEntity m : panel.findByTenantIdAndInterviewId(tenant, interviewId)) {
            out.add(m.getUserId());
        }
        return out;
    }

    /** Kit scorecards: every focus area once, by key; scores 1 to 4 or null (not assessed). */
    private List<AreaScore> checkAgainstKit(InterviewKitEntity kit, List<AreaScore> input) {
        Map<String, FocusArea> areas = new HashMap<>();
        for (FocusArea a : kits.focusAreas(kit)) areas.put(a.key(), a);
        List<AreaScore> given = input == null ? List.of() : input;
        Set<String> seen = new HashSet<>();
        List<AreaScore> out = new ArrayList<>();
        for (AreaScore s : given) {
            if (s == null || s.area() == null || !areas.containsKey(s.area())) {
                throw invalid("Score only the focus areas in this interview's kit");
            }
            if (!seen.add(s.area())) {
                throw invalid("Each focus area is scored once: " + s.area());
            }
            if (s.score() != null && (s.score() < 1 || s.score() > 4)) {
                throw invalid("Kit scores run from 1 to 4");
            }
            String note = trim(s.note());
            if (note != null && note.length() > MAX_NOTE) {
                throw invalid("Evidence notes can be at most " + MAX_NOTE + " characters");
            }
            if (s.score() != null && note == null) {
                throw invalid("Add the evidence behind your score for " + areas.get(s.area()).name());
            }
            out.add(new AreaScore(s.area(), s.score(), note));
        }
        if (out.stream().allMatch(s -> s.score() == null)) {
            throw invalid("Score at least one focus area");
        }
        return out;
    }

    private static List<AreaScore> checkFreeform(List<AreaScore> input) {
        List<AreaScore> out = new ArrayList<>();
        for (AreaScore s : input == null ? List.<AreaScore>of() : input) {
            if (s == null || s.area() == null || s.area().isBlank() || s.score() == null
                    || s.score() < 1 || s.score() > 5) {
                throw invalid("Each area needs a name and a score from 1 to 5");
            }
            out.add(new AreaScore(s.area().trim(), s.score(), trim(s.note())));
        }
        return out;
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(
                ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}

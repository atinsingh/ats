package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.ApplicationEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationJpaRepository;
import com.jobocate.application.infrastructure.persistence.ApplicationNoteEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationNoteJpaRepository;
import com.jobocate.application.infrastructure.persistence.ApplicationRequirementCheckEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationRequirementCheckEntity.Status;
import com.jobocate.application.infrastructure.persistence.ApplicationRequirementCheckJpaRepository;
import com.jobocate.application.infrastructure.persistence.ApplicationTimelineEntryEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationTimelineEntryEntity.TimelineEntryType;
import com.jobocate.application.infrastructure.persistence.ApplicationTimelineJpaRepository;
import com.jobocate.platform.security.JobocateAuthentication;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Notes and requirement checks for the application review workspace (IATS-257). Tenant and acting
 * person come from trusted auth only. Every write is attributable and leaves a timeline entry that
 * carries no note or resume text, so the activity log never copies personal content.
 */
@Service
public class ApplicationReviewService {

    static final int MAX_NOTE = 10_000;
    static final int MAX_QUESTION = 600;
    static final int MAX_QUOTE = 2_000;
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9._:-]{1,128}");

    private final ApplicationJpaRepository applications;
    private final ApplicationNoteJpaRepository notes;
    private final ApplicationRequirementCheckJpaRepository checks;
    private final ApplicationTimelineJpaRepository timeline;

    public ApplicationReviewService(
            ApplicationJpaRepository applications,
            ApplicationNoteJpaRepository notes,
            ApplicationRequirementCheckJpaRepository checks,
            ApplicationTimelineJpaRepository timeline) {
        this.applications = applications;
        this.notes = notes;
        this.checks = checks;
        this.timeline = timeline;
    }

    // ------------------------------------------------------------------ notes

    @Transactional(readOnly = true)
    public List<ApplicationNoteEntity> notes(UUID applicationId) {
        UUID tenant = TenantContext.requireTenant();
        load(tenant, applicationId);
        return notes.visibleTo(tenant, applicationId, actor());
    }

    @Transactional
    public ApplicationNoteEntity addNote(UUID applicationId, String body, String visibility) {
        UUID tenant = TenantContext.requireTenant();
        ApplicationEntity app = load(tenant, applicationId);
        String text = body == null ? "" : body.strip();
        if (text.isEmpty() || text.length() > MAX_NOTE) {
            throw invalid("A note needs 1 to " + MAX_NOTE + " characters.");
        }
        String vis = visibility == null || visibility.isBlank() ? "TEAM" : visibility.trim().toUpperCase();
        if (!vis.equals("TEAM") && !vis.equals("PRIVATE")) throw invalid("Visibility is TEAM or PRIVATE.");
        UUID actor = requireActor();
        ApplicationNoteEntity n = new ApplicationNoteEntity();
        n.setId(UUID.randomUUID());
        n.setApplicationId(app.getId());
        n.setTenantId(tenant);
        n.setAuthorUserId(actor);
        n.setBodyMd(text);
        n.setVisibility(vis);
        notes.save(n);
        // Private notes leave no trace on the shared timeline; team notes leave a content-free entry.
        if (vis.equals("TEAM")) {
            appendTimeline(app, TimelineEntryType.NOTE_ADDED, null, null, actor, "Note added", Map.of("noteId", n.getId().toString()));
        }
        return n;
    }

    // --------------------------------------------------------- requirement checks

    @Transactional(readOnly = true)
    public List<ApplicationRequirementCheckEntity> checks(UUID applicationId) {
        UUID tenant = TenantContext.requireTenant();
        load(tenant, applicationId);
        return checks.findByTenantIdAndApplicationIdOrderByCreatedAtAsc(tenant, applicationId);
    }

    /** Counts per application for a queue, in one query. Unknown ids are skipped. */
    @Transactional(readOnly = true)
    public Map<UUID, List<ApplicationRequirementCheckEntity>> checksFor(Collection<UUID> applicationIds) {
        UUID tenant = TenantContext.requireTenant();
        Map<UUID, List<ApplicationRequirementCheckEntity>> out = new HashMap<>();
        if (applicationIds.isEmpty()) return out;
        for (ApplicationRequirementCheckEntity c : checks.findByTenantIdAndApplicationIdIn(tenant, applicationIds)) {
            out.computeIfAbsent(c.getApplicationId(), k -> new java.util.ArrayList<>()).add(c);
        }
        return out;
    }

    public record CheckCommand(
            String requirementText,
            Status status,
            UUID resumeId,
            String evidenceQuote,
            Integer evidenceStart,
            Integer evidenceEnd,
            String questionText,
            Long expectedVersion) {}

    @Transactional
    public ApplicationRequirementCheckEntity putCheck(UUID applicationId, String key, CheckCommand cmd) {
        UUID tenant = TenantContext.requireTenant();
        ApplicationEntity app = load(tenant, applicationId);
        if (key == null || !KEY.matcher(key).matches()) throw invalid("Requirement key is not valid.");
        if (cmd.status() == null) throw invalid("Status is required.");
        String reqText = trimTo(cmd.requirementText(), 500);
        if (reqText == null) throw invalid("Requirement text is required.");
        String question = trimTo(cmd.questionText(), MAX_QUESTION + 1);
        if (question != null && question.length() > MAX_QUESTION) throw invalid("Questions are at most " + MAX_QUESTION + " characters.");
        if (cmd.status() == Status.CLARIFY && question == null) throw invalid("A question to clarify needs its text.");
        String quote = trimTo(cmd.evidenceQuote(), MAX_QUOTE + 1);
        if (quote != null && quote.length() > MAX_QUOTE) throw invalid("Evidence quotes are at most " + MAX_QUOTE + " characters.");
        Integer start = cmd.evidenceStart();
        Integer end = cmd.evidenceEnd();
        if ((start == null) != (end == null) || (start != null && (start < 0 || end <= start))) {
            throw invalid("Evidence span is not valid.");
        }
        if (cmd.status() == Status.VERIFIED && quote == null) {
            throw invalid("Verifying needs the resume passage it rests on.");
        }
        // Evidence must come from the resume this application was made with, when one is recorded.
        if (cmd.resumeId() != null && app.getResumeIdUsed() != null && !cmd.resumeId().equals(app.getResumeIdUsed())) {
            throw new ApplicationException(
                    ApplicationErrorCodes.VALIDATION_FAILED,
                    HttpStatus.CONFLICT,
                    "That passage is from a different resume than this application. Reload and check again.");
        }

        UUID actor = requireActor();
        ApplicationRequirementCheckEntity row =
                checks.findByTenantIdAndApplicationIdAndRequirementKey(tenant, applicationId, key).orElse(null);
        String from = row == null ? "OPEN" : row.getStatus().name();
        if (row == null) {
            if (cmd.expectedVersion() != null && cmd.expectedVersion() != -1L) throw stale();
            row = new ApplicationRequirementCheckEntity();
            row.setId(UUID.randomUUID());
            row.setTenantId(tenant);
            row.setApplicationId(applicationId);
            row.setRequirementKey(key);
            row.setCreatedByUserId(actor);
        } else if (cmd.expectedVersion() != null && !Objects.equals(cmd.expectedVersion(), row.getVersion())) {
            throw stale();
        }
        row.setRequirementText(reqText);
        row.setStatus(cmd.status());
        row.setResumeId(cmd.resumeId());
        row.setEvidenceQuote(quote);
        row.setEvidenceStart(start);
        row.setEvidenceEnd(end);
        row.setQuestionText(question);
        row.setUpdatedByUserId(actor);
        try {
            row = checks.saveAndFlush(row);
        } catch (OptimisticLockingFailureException e) {
            throw stale();
        }
        if (!from.equals(cmd.status().name())) {
            appendTimeline(
                    app,
                    TimelineEntryType.REQUIREMENT_CHECKED,
                    from,
                    cmd.status().name(),
                    actor,
                    "Requirement " + label(cmd.status()) + ": " + reqText,
                    Map.of("requirementKey", key));
        }
        return row;
    }

    @Transactional(readOnly = true)
    public List<ApplicationEntity> byCandidates(Collection<UUID> candidateIds) {
        if (candidateIds.isEmpty()) return List.of();
        return applications.findByTenantIdAndCandidateProfileIdIn(TenantContext.requireTenant(), candidateIds);
    }

    // ------------------------------------------------------------------ helpers

    private static String label(Status s) {
        return switch (s) {
            case OPEN -> "reopened";
            case VERIFIED -> "verified";
            case CLARIFY -> "needs a question";
            case NOT_SHOWN -> "not shown on resume";
        };
    }

    private ApplicationEntity load(UUID tenant, UUID id) {
        return applications
                .findByTenantIdAndId(tenant, id)
                .orElseThrow(
                        () -> new ApplicationException(
                                ApplicationErrorCodes.APPLICATION_NOT_FOUND, HttpStatus.NOT_FOUND, "Application not found"));
    }

    private void appendTimeline(
            ApplicationEntity app, TimelineEntryType type, String from, String to, UUID actor, String summary, Map<String, Object> meta) {
        ApplicationTimelineEntryEntity row = new ApplicationTimelineEntryEntity();
        row.setId(UUID.randomUUID());
        row.setApplicationId(app.getId());
        row.setTenantId(app.getTenantId());
        row.setEntryType(type);
        row.setFromValue(from);
        row.setToValue(to);
        row.setActorUserId(actor);
        row.setActorRole("RECRUITER");
        row.setSummary(summary.length() > 480 ? summary.substring(0, 480) : summary);
        row.setMetadata(new HashMap<>(meta));
        row.setCreatedAt(Instant.now());
        timeline.save(row);
    }

    static UUID actor() {
        return SecurityContextHolder.getContext().getAuthentication() instanceof JobocateAuthentication a ? a.userId() : null;
    }

    private static UUID requireActor() {
        UUID a = actor();
        if (a == null) {
            throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.UNAUTHORIZED, "Sign in again.");
        }
        return a;
    }

    private static String trimTo(String s, int max) {
        if (s == null) return null;
        String t = s.strip();
        if (t.isEmpty()) return null;
        return t.length() > max ? t.substring(0, max) : t;
    }

    private static ApplicationException invalid(String msg) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, msg);
    }

    private static ApplicationException stale() {
        return new ApplicationException(
                ApplicationErrorCodes.OPTIMISTIC_LOCK_CONFLICT,
                HttpStatus.CONFLICT,
                "Someone else changed this requirement. Reload to see their decision.");
    }
}

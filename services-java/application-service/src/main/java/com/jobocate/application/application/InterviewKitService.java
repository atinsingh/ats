package com.jobocate.application.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.application.infrastructure.persistence.InterviewKitEntity;
import com.jobocate.application.infrastructure.persistence.InterviewKitJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Interview kits: one per interview round. A job's kits form its interview loop; kits without a
 * job are the firm's library and are copied into a job. Every read and write is scoped to the
 * tenant from trusted auth. A kit says what to assess and how to score it; it never decides.
 */
@Service
public class InterviewKitService {

    static final int MAX_AREAS = 10;
    static final int MAX_QUESTIONS = 10;
    static final int MAX_KITS_PER_JOB = 12;
    static final int MAX_TEXT = 500;
    static final List<String> RUBRIC_LEVELS = List.of("1", "2", "3", "4");
    private static final Pattern KEY = Pattern.compile("[a-z0-9][a-z0-9-]{0,47}");

    private final InterviewKitJpaRepository kits;
    private final ObjectMapper json;

    public InterviewKitService(InterviewKitJpaRepository kits, ObjectMapper json) {
        this.kits = kits;
        this.json = json;
    }

    /** One focus area: what to assess, the questions to ask and a 1 to 4 rubric with anchors. */
    public record FocusArea(
            String key, String name, String description, List<String> questions,
            Map<String, String> rubric) {}

    public record KitCommand(
            String name,
            Integer position,
            InterviewType interviewType,
            Integer durationMinutes,
            List<FocusArea> focusAreas) {}

    @Transactional
    public InterviewKitEntity create(UUID jobId, KitCommand cmd, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        if (jobId != null
                && kits.countByTenantIdAndJobIdAndArchivedAtIsNull(tenant, jobId)
                        >= MAX_KITS_PER_JOB) {
            throw invalid("A job can have at most " + MAX_KITS_PER_JOB + " interview rounds");
        }
        InterviewKitEntity kit = new InterviewKitEntity(UUID.randomUUID(), tenant, jobId);
        apply(kit, cmd);
        kit.setCreatedByUserId(actorUserId);
        kit.setUpdatedByUserId(actorUserId);
        return kits.save(kit);
    }

    @Transactional
    public InterviewKitEntity update(UUID id, KitCommand cmd, UUID actorUserId) {
        InterviewKitEntity kit = load(id);
        if (kit.getArchivedAt() != null) {
            throw new ApplicationException(
                    ApplicationErrorCodes.INTERVIEW_INVALID_STATE,
                    HttpStatus.CONFLICT,
                    "This interview kit was removed");
        }
        apply(kit, cmd);
        kit.setUpdatedByUserId(actorUserId);
        return kits.save(kit);
    }

    /** Copies a kit (usually from the library) into a job's loop, as the last round. */
    @Transactional
    public InterviewKitEntity copyToJob(UUID id, UUID jobId, UUID actorUserId) {
        if (jobId == null) {
            throw invalid("Choose the job to copy the kit into");
        }
        InterviewKitEntity source = load(id);
        UUID tenant = source.getTenantId();
        long existing = kits.countByTenantIdAndJobIdAndArchivedAtIsNull(tenant, jobId);
        return create(
                jobId,
                new KitCommand(
                        source.getName(),
                        (int) existing,
                        source.getInterviewType(),
                        source.getDurationMinutes(),
                        focusAreas(source)),
                actorUserId);
    }

    /** Removes a kit from its loop or the library. Past interviews keep pointing at it. */
    @Transactional
    public void archive(UUID id, UUID actorUserId) {
        InterviewKitEntity kit = load(id);
        if (kit.getArchivedAt() == null) {
            kit.archive(Instant.now());
            kit.setUpdatedByUserId(actorUserId);
            kits.save(kit);
        }
    }

    @Transactional(readOnly = true)
    public List<InterviewKitEntity> listForJob(UUID jobId) {
        return kits.findByTenantIdAndJobIdAndArchivedAtIsNullOrderByPositionAscCreatedAtAsc(
                TenantContext.requireTenant(), jobId);
    }

    @Transactional(readOnly = true)
    public List<InterviewKitEntity> listLibrary() {
        return kits.findByTenantIdAndJobIdIsNullAndArchivedAtIsNullOrderByNameAsc(
                TenantContext.requireTenant());
    }

    @Transactional(readOnly = true)
    public InterviewKitEntity get(UUID id) {
        return load(id);
    }

    /**
     * Checks that a kit may be used for an interview on this job: same tenant, not removed, and
     * either the job's own kit or a library kit.
     */
    @Transactional(readOnly = true)
    public InterviewKitEntity requireUsableFor(UUID kitId, UUID jobId) {
        InterviewKitEntity kit = load(kitId);
        if (kit.getArchivedAt() != null
                || (kit.getJobId() != null && !kit.getJobId().equals(jobId))) {
            throw invalid("This interview kit can't be used for this job");
        }
        return kit;
    }

    public List<FocusArea> focusAreas(InterviewKitEntity kit) {
        try {
            return json.readValue(kit.getFocusAreas(), new TypeReference<List<FocusArea>>() {});
        } catch (JsonProcessingException e) {
            return List.of();
        }
    }

    private void apply(InterviewKitEntity kit, KitCommand cmd) {
        String name = trim(cmd.name());
        if (name == null || name.length() > 120) {
            throw invalid("A kit needs a name of at most 120 characters");
        }
        if (cmd.interviewType() == null) {
            throw invalid("Choose the interview type");
        }
        int duration = cmd.durationMinutes() == null ? 45 : cmd.durationMinutes();
        if (duration < 10 || duration > 480) {
            throw invalid("An interview round lasts from 10 to 480 minutes");
        }
        int position = cmd.position() == null ? kit.getPosition() : cmd.position();
        if (position < 0 || position >= 100) {
            throw invalid("The round position must be from 0 to 99");
        }
        List<FocusArea> areas = clean(cmd.focusAreas());
        kit.setName(name);
        kit.setInterviewType(cmd.interviewType());
        kit.setDurationMinutes(duration);
        kit.setPosition(position);
        try {
            kit.setFocusAreas(json.writeValueAsString(areas));
        } catch (JsonProcessingException e) {
            throw invalid("Could not read the focus areas");
        }
    }

    /** Validates focus areas and returns them trimmed, with rubric levels in order. */
    static List<FocusArea> clean(List<FocusArea> input) {
        if (input == null || input.isEmpty()) {
            throw invalid("A kit needs at least one focus area");
        }
        if (input.size() > MAX_AREAS) {
            throw invalid("A kit can have at most " + MAX_AREAS + " focus areas");
        }
        Set<String> keys = new HashSet<>();
        List<FocusArea> out = new ArrayList<>();
        for (FocusArea a : input) {
            if (a == null) {
                throw invalid("A focus area is empty");
            }
            String key = trim(a.key());
            if (key == null || !KEY.matcher(key).matches()) {
                throw invalid("Each focus area needs a short key of lower-case letters, digits and dashes");
            }
            if (!keys.add(key)) {
                throw invalid("Focus area keys must be different: " + key);
            }
            String name = trim(a.name());
            if (name == null || name.length() > 120) {
                throw invalid("Each focus area needs a name of at most 120 characters");
            }
            String description = trim(a.description());
            checkLength(description, "A focus area description");
            List<String> questions = new ArrayList<>();
            if (a.questions() != null) {
                for (String q : a.questions()) {
                    String t = trim(q);
                    if (t != null) {
                        checkLength(t, "A question");
                        questions.add(t);
                    }
                }
            }
            if (questions.size() > MAX_QUESTIONS) {
                throw invalid("A focus area can have at most " + MAX_QUESTIONS + " questions");
            }
            Map<String, String> rubric = new LinkedHashMap<>();
            for (String level : RUBRIC_LEVELS) {
                String anchor = a.rubric() == null ? null : trim(a.rubric().get(level));
                if (anchor == null) {
                    throw invalid("Describe what a " + level + " looks like for " + name);
                }
                checkLength(anchor, "A rubric anchor");
                rubric.put(level, anchor);
            }
            if (a.rubric() != null && a.rubric().size() != RUBRIC_LEVELS.size()) {
                throw invalid("The rubric has exactly four levels, 1 to 4");
            }
            out.add(new FocusArea(key, name, description, List.copyOf(questions), rubric));
        }
        return out;
    }

    private InterviewKitEntity load(UUID id) {
        return kits.findByTenantIdAndId(TenantContext.requireTenant(), id)
                .orElseThrow(
                        () ->
                                new ApplicationException(
                                        ApplicationErrorCodes.INTERVIEW_KIT_NOT_FOUND,
                                        HttpStatus.NOT_FOUND,
                                        "Interview kit not found"));
    }

    private static void checkLength(String s, String what) {
        if (s != null && s.length() > MAX_TEXT) {
            throw invalid(what + " can be at most " + MAX_TEXT + " characters");
        }
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(
                ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}

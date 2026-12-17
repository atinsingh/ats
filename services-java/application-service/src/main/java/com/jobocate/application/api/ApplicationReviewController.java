package com.jobocate.application.api;

import com.jobocate.application.application.ApplicationReviewService;
import com.jobocate.application.application.ApplicationReviewService.CheckCommand;
import com.jobocate.application.infrastructure.persistence.ApplicationNoteEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationRequirementCheckEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationRequirementCheckEntity.Status;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Application review workspace (IATS-257): notes and per-requirement decisions. Recruiter-side roles
 * only (see SecurityConfig). Nothing here contacts a candidate or changes a stage.
 */
@RestController
@RequestMapping("/api/v1/applications")
public class ApplicationReviewController {

    private final ApplicationReviewService review;

    public ApplicationReviewController(ApplicationReviewService review) {
        this.review = review;
    }

    @GetMapping("/{id}/notes")
    public List<NoteResponse> notes(@PathVariable("id") UUID id) {
        return review.notes(id).stream().map(NoteResponse::from).toList();
    }

    @PostMapping("/{id}/notes")
    @ResponseStatus(HttpStatus.CREATED)
    public NoteResponse addNote(@PathVariable("id") UUID id, @RequestBody NoteRequest body) {
        return NoteResponse.from(review.addNote(id, body.body(), body.visibility()));
    }

    @GetMapping("/{id}/requirement-checks")
    public List<CheckResponse> checks(@PathVariable("id") UUID id) {
        return review.checks(id).stream().map(CheckResponse::from).toList();
    }

    @PutMapping("/{id}/requirement-checks/{key}")
    public CheckResponse putCheck(
            @PathVariable("id") UUID id, @PathVariable("key") String key, @RequestBody CheckRequest body) {
        return CheckResponse.from(
                review.putCheck(
                        id,
                        key,
                        new CheckCommand(
                                body.requirementText(),
                                body.status(),
                                body.resumeId(),
                                body.evidenceQuote(),
                                body.evidenceStart(),
                                body.evidenceEnd(),
                                body.questionText(),
                                body.expectedVersion())));
    }

    /** Per application: how many requirements are decided and how many questions are open. */
    @PostMapping("/requirement-checks/summary")
    public Map<String, Summary> summary(@RequestBody SummaryRequest body) {
        List<UUID> ids = body.applicationIds() == null ? List.of() : body.applicationIds().stream().limit(500).toList();
        Map<String, Summary> out = new LinkedHashMap<>();
        review.checksFor(ids).forEach((app, rows) -> {
            int verified = 0, clarify = 0, notShown = 0;
            for (ApplicationRequirementCheckEntity r : rows) {
                switch (r.getStatus()) {
                    case VERIFIED -> verified++;
                    case CLARIFY -> clarify++;
                    case NOT_SHOWN -> notShown++;
                    default -> {}
                }
            }
            out.put(app.toString(), new Summary(verified, clarify, notShown));
        });
        return out;
    }

    /** Every application by these people in this firm, so one person's separate applications stay visible. */
    @PostMapping("/by-candidates")
    public List<PersonApplication> byCandidates(@RequestBody ByCandidatesRequest body) {
        List<UUID> ids = body.candidateIds() == null ? List.of() : body.candidateIds().stream().distinct().limit(500).toList();
        return review.byCandidates(ids).stream()
                .map(a -> new PersonApplication(a.getId().toString(), a.getJobId().toString(), a.getCandidateProfileId().toString(), a.getStatus().name(), a.getAppliedAt()))
                .toList();
    }

    public record ByCandidatesRequest(List<UUID> candidateIds) {}

    public record PersonApplication(String id, String jobId, String candidateProfileId, String status, Instant appliedAt) {}

    public record NoteRequest(String body, String visibility) {}

    public record NoteResponse(
            String id, String applicationId, String authorUserId, String body, String visibility, Instant createdAt) {
        static NoteResponse from(ApplicationNoteEntity n) {
            return new NoteResponse(
                    n.getId().toString(),
                    n.getApplicationId().toString(),
                    n.getAuthorUserId().toString(),
                    n.getBodyMd(),
                    n.getVisibility(),
                    n.getCreatedAt());
        }
    }

    public record CheckRequest(
            String requirementText,
            Status status,
            UUID resumeId,
            String evidenceQuote,
            Integer evidenceStart,
            Integer evidenceEnd,
            String questionText,
            Long expectedVersion) {}

    public record CheckResponse(
            String id,
            String requirementKey,
            String requirementText,
            String status,
            String resumeId,
            String evidenceQuote,
            Integer evidenceStart,
            Integer evidenceEnd,
            String questionText,
            String updatedByUserId,
            Instant updatedAt,
            long version) {
        static CheckResponse from(ApplicationRequirementCheckEntity c) {
            return new CheckResponse(
                    c.getId().toString(),
                    c.getRequirementKey(),
                    c.getRequirementText(),
                    c.getStatus().name(),
                    c.getResumeId() == null ? null : c.getResumeId().toString(),
                    c.getEvidenceQuote(),
                    c.getEvidenceStart(),
                    c.getEvidenceEnd(),
                    c.getQuestionText(),
                    c.getUpdatedByUserId() == null ? null : c.getUpdatedByUserId().toString(),
                    c.getUpdatedAt(),
                    c.getVersion() == null ? 0 : c.getVersion());
        }
    }

    public record SummaryRequest(List<UUID> applicationIds) {}

    public record Summary(int verified, int clarify, int notShown) {}
}

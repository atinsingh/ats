package com.jobocate.application.api;

import com.jobocate.application.application.InterviewKitService;
import com.jobocate.application.application.InterviewKitService.FocusArea;
import com.jobocate.application.application.InterviewKitService.KitCommand;
import com.jobocate.application.infrastructure.persistence.InterviewEntity.InterviewType;
import com.jobocate.application.infrastructure.persistence.InterviewKitEntity;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Interview kits: a job's interview loop (with jobId) or the firm's library (without). Recruiter
 * roles only; see SecurityConfig.
 */
@RestController
@RequestMapping("/api/v1/interview-kits")
public class InterviewKitController {

    private final InterviewKitService service;

    public InterviewKitController(InterviewKitService service) {
        this.service = service;
    }

    /** A job's loop in round order when jobId is given, otherwise the library by name. */
    @GetMapping
    public List<KitResponse> list(@RequestParam(value = "jobId", required = false) UUID jobId) {
        List<InterviewKitEntity> rows =
                jobId != null ? service.listForJob(jobId) : service.listLibrary();
        return rows.stream().map(this::toResponse).toList();
    }

    @GetMapping("/{id}")
    public KitResponse get(@PathVariable("id") UUID id) {
        return toResponse(service.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public KitResponse create(
            @RequestBody KitRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        return toResponse(service.create(body.jobId(), body.toCommand(), actorUserId));
    }

    @PutMapping("/{id}")
    public KitResponse update(
            @PathVariable("id") UUID id,
            @RequestBody KitRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        return toResponse(service.update(id, body.toCommand(), actorUserId));
    }

    @PostMapping("/{id}/copy")
    @ResponseStatus(HttpStatus.CREATED)
    public KitResponse copy(
            @PathVariable("id") UUID id,
            @RequestBody CopyRequest body,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        return toResponse(service.copyToJob(id, body.jobId(), actorUserId));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void archive(
            @PathVariable("id") UUID id,
            @RequestHeader(value = "X-Jobocate-User-Id", required = false) UUID actorUserId) {
        service.archive(id, actorUserId);
    }

    private KitResponse toResponse(InterviewKitEntity k) {
        return new KitResponse(
                k.getId(),
                k.getJobId(),
                k.getName(),
                k.getPosition(),
                k.getInterviewType(),
                k.getDurationMinutes(),
                service.focusAreas(k),
                k.getUpdatedAt());
    }

    public record KitRequest(
            UUID jobId,
            String name,
            Integer position,
            InterviewType interviewType,
            Integer durationMinutes,
            List<FocusArea> focusAreas) {
        KitCommand toCommand() {
            return new KitCommand(name, position, interviewType, durationMinutes, focusAreas);
        }
    }

    public record CopyRequest(UUID jobId) {}

    public record KitResponse(
            UUID id,
            UUID jobId,
            String name,
            int position,
            InterviewType interviewType,
            int durationMinutes,
            List<FocusArea> focusAreas,
            Instant updatedAt) {}
}

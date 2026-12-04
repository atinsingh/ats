package com.jobocate.application.api;

import com.jobocate.application.api.ApplicationController.ApplicationResponse;
import com.jobocate.application.application.ApplicationService;
import com.jobocate.application.application.ApplicationService.SubmitApplicationCommand;
import com.jobocate.application.infrastructure.persistence.ApplicationSource;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Creates an application from resume intake (the public apply link's server, later apply by email
 * and import). Guarded by the internal token on {@code /internal/**}; browsers never call it. The
 * tenant header comes from the caller's server-side lookup of the published job.
 */
@RestController
@RequestMapping("/internal/v1/applications")
public class InternalIntakeApplicationController {

    private final ApplicationService applications;

    public InternalIntakeApplicationController(ApplicationService applications) {
        this.applications = applications;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApplicationResponse create(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId,
            @RequestHeader(value = "X-Correlation-Id", required = false) UUID correlationId,
            @Valid @RequestBody IntakeApplicationRequest body) {
        ApplicationSource source = body.source() == null ? ApplicationSource.APPLY_LINK : body.source();
        return ApplicationResponse.from(
                applications.submitFromIntake(
                        tenantId,
                        new SubmitApplicationCommand(
                                body.jobId(),
                                body.candidateProfileId(),
                                source,
                                body.idempotencyKey(),
                                body.resumeId(),
                                body.coverLetterText(),
                                null,
                                "APPLICANT",
                                correlationId),
                        body.sourceDetail()));
    }

    public record IntakeApplicationRequest(
            @NotNull UUID jobId,
            @NotNull UUID candidateProfileId,
            @NotNull UUID resumeId,
            ApplicationSource source,
            @Size(max = 128) String sourceDetail,
            @Size(max = 200) String idempotencyKey,
            @Size(max = 10000) String coverLetterText) {}
}

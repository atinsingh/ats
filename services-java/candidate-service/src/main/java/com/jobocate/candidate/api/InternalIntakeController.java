package com.jobocate.candidate.api;

import com.jobocate.candidate.application.IntakeService;
import com.jobocate.candidate.application.IntakeService.ImportCommand;
import com.jobocate.candidate.application.IntakeService.ImportResult;
import com.jobocate.candidate.application.IntakeService.IntakeCommand;
import com.jobocate.candidate.application.IntakeService.IntakeResult;
import com.jobocate.candidate.application.ResumeException;
import com.jobocate.candidate.infrastructure.persistence.ResumeSource;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * Resume intake for trusted server code only (the public apply link's server, later apply by email
 * and archive import). Guarded by the internal token on {@code /internal/**}; browsers never call
 * it. The caller sets the tenant header from its own server-side lookup of the published job.
 */
@RestController
@RequestMapping("/internal/v1/intake")
public class InternalIntakeController {

    private final IntakeService intake;

    public InternalIntakeController(IntakeService intake) {
        this.intake = intake;
    }

    @PostMapping(path = "/resumes", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<IntakeResult> receive(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId,
            @RequestParam("fullName") String fullName,
            @RequestParam("email") String email,
            @RequestParam(value = "phone", required = false) String phone,
            @RequestParam(value = "jobId", required = false) UUID jobId,
            @RequestParam(value = "source", required = false) ResumeSource source,
            @RequestParam(value = "sourceDetail", required = false) String sourceDetail,
            @RequestParam("privacyNoticeVersion") String privacyNoticeVersion,
            @RequestParam("aiNoticeVersion") String aiNoticeVersion,
            @RequestParam(value = "userAgent", required = false) String userAgent,
            @RequestPart(value = "resume", required = false) MultipartFile resume) {
        if (resume == null || resume.isEmpty()) {
            throw new ResumeException(
                    ResumeException.Kind.VALIDATION_FAILED, "a resume file is required");
        }
        byte[] bytes;
        try {
            bytes = resume.getBytes();
        } catch (IOException e) {
            throw new ResumeException(ResumeException.Kind.VALIDATION_FAILED, "resume could not be read");
        }
        IntakeResult result = intake.receive(
                tenantId,
                new IntakeCommand(
                        fullName,
                        email,
                        phone,
                        jobId,
                        source,
                        sourceDetail,
                        privacyNoticeVersion,
                        aiNoticeVersion,
                        userAgent,
                        resume.getOriginalFilename(),
                        resume.getContentType(),
                        bytes));
        return ResponseEntity.status(result.replayed() ? HttpStatus.OK : HttpStatus.CREATED)
                .body(result);
    }

    /**
     * One resume from the firm's own archive (the bulk loader). Like the import screen, it records no
     * consent: these people agreed to nothing through us.
     */
    @PostMapping(path = "/archive", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ImportResult> archive(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId,
            @RequestParam("fullName") String fullName,
            @RequestParam("email") String email,
            @RequestParam(value = "phone", required = false) String phone,
            @RequestParam(value = "headline", required = false) String headline,
            @RequestParam(value = "city", required = false) String city,
            @RequestParam(value = "region", required = false) String region,
            @RequestParam(value = "country", required = false) String country,
            @RequestParam(value = "batch", required = false) String batch,
            @RequestPart("resume") MultipartFile resume) {
        byte[] bytes;
        try {
            bytes = resume.getBytes();
        } catch (IOException e) {
            throw new ResumeException(ResumeException.Kind.VALIDATION_FAILED, "resume could not be read");
        }
        ImportResult result = intake.importRow(
                tenantId,
                new ImportCommand(
                        fullName, email, phone, headline, city, region, country, batch,
                        resume.getOriginalFilename(), resume.getContentType(), bytes));
        return ResponseEntity.status(result.resumeAlreadyKept() ? HttpStatus.OK : HttpStatus.CREATED).body(result);
    }
}

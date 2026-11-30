package com.jobocate.candidate.api;

import com.jobocate.candidate.application.IntakeService;
import com.jobocate.candidate.application.IntakeService.ImportCommand;
import com.jobocate.candidate.application.IntakeService.ImportResult;
import com.jobocate.candidate.application.ResumeException;
import com.jobocate.platform.tenant.TenantContext;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * Archive import for recruiters: one call per spreadsheet row, with the row's resume file when
 * there is one. The tenant comes from the recruiter's own sign-in. Recruiter roles only.
 */
@RestController
@RequestMapping("/api/v1/imports")
public class ImportController {

    private final IntakeService intake;

    public ImportController(IntakeService intake) {
        this.intake = intake;
    }

    @PostMapping(path = "/candidates", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ImportResult> importRow(
            @RequestParam("fullName") String fullName,
            @RequestParam("email") String email,
            @RequestParam(value = "phone", required = false) String phone,
            @RequestParam(value = "headline", required = false) String headline,
            @RequestParam(value = "city", required = false) String city,
            @RequestParam(value = "region", required = false) String region,
            @RequestParam(value = "country", required = false) String country,
            @RequestParam(value = "batch", required = false) String batch,
            @RequestPart(value = "resume", required = false) MultipartFile resume) {
        byte[] bytes = null;
        if (resume != null && !resume.isEmpty()) {
            try {
                bytes = resume.getBytes();
            } catch (IOException e) {
                throw new ResumeException(ResumeException.Kind.VALIDATION_FAILED, "resume could not be read");
            }
        }
        ImportResult result = intake.importRow(
                TenantContext.requireTenant(),
                new ImportCommand(
                        fullName, email, phone, headline, city, region, country, batch,
                        resume == null ? null : resume.getOriginalFilename(),
                        resume == null ? null : resume.getContentType(),
                        bytes));
        boolean nothingNew = !result.profileCreated() && (result.resumeId() == null || result.resumeAlreadyKept());
        return ResponseEntity.status(nothingNew ? HttpStatus.OK : HttpStatus.CREATED).body(result);
    }
}

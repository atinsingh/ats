package com.jobocate.application.api;

import com.jobocate.application.application.CandidateDataService;
import com.jobocate.application.application.CandidateDataService.Activity;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Called by candidate-service only (IATS-232), with the full internal token (the portal's token
 * is not accepted here): one person's data for an access request, and their pipeline activity
 * for the retention list.
 */
@RestController
@RequestMapping("/internal/v1/candidates/{candidateId}")
public class InternalCandidateDataController {

    private final CandidateDataService data;

    public InternalCandidateDataController(CandidateDataService data) {
        this.data = data;
    }

    @GetMapping(value = "/personal-data", produces = MediaType.APPLICATION_JSON_VALUE)
    public String personalData(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId, @PathVariable("candidateId") UUID candidateId) {
        return data.export(tenantId, candidateId);
    }

    @GetMapping("/activity")
    public Activity activity(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId, @PathVariable("candidateId") UUID candidateId) {
        return data.activity(tenantId, candidateId);
    }
}

package com.jobocate.candidate.api;

import com.jobocate.candidate.application.HealthReportService;
import com.jobocate.candidate.application.HealthReportService.HealthReport;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** The firm's Database Health Report. Recruiter roles. Aggregates only. */
@RestController
public class HealthReportController {

    private final HealthReportService reports;

    public HealthReportController(HealthReportService reports) {
        this.reports = reports;
    }

    @GetMapping("/api/v1/reports/database-health")
    public HealthReport databaseHealth() {
        return reports.report(TenantContext.requireTenant(), Instant.now());
    }
}

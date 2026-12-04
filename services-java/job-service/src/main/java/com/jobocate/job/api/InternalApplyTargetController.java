package com.jobocate.job.api;

import com.jobocate.job.application.ApplyTargetService;
import com.jobocate.job.application.ApplyTargetService.ApplyTarget;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * For the public apply link's server only, behind the internal token on {@code /internal/**}. It
 * looks up the job by id across tenants, because the applicant has no tenant; the tenant it returns
 * is what the caller then uses for intake. Unknown, draft, closed and archived jobs are 404.
 */
@RestController
@RequestMapping("/internal/v1/jobs")
public class InternalApplyTargetController {

    private final ApplyTargetService targets;

    public InternalApplyTargetController(ApplyTargetService targets) {
        this.targets = targets;
    }

    @GetMapping("/{id}/apply-target")
    public ResponseEntity<ApplyTarget> applyTarget(@PathVariable("id") UUID id) {
        return targets.find(id).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.notFound().build());
    }
}

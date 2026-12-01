package com.jobocate.application.api;

import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckService;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import com.jobocate.application.infrastructure.backgroundcheck.MockBackgroundCheckProvider;
import com.jobocate.platform.security.HostedEnvironmentGuard;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Moves a mock partner case along, as a partner webhook would. Local machines only; a hosted
 * environment answers 404. Service token only (/internal/**).
 */
@RestController
public class InternalMockBackgroundCheckController {

    private final MockBackgroundCheckProvider mock;
    private final BackgroundCheckService service;
    private final boolean local;

    public InternalMockBackgroundCheckController(MockBackgroundCheckProvider mock, BackgroundCheckService service) {
        this.mock = mock;
        this.service = service;
        this.local = HostedEnvironmentGuard.isLocal(HostedEnvironmentGuard.currentEnvironment());
    }

    public record Simulate(CheckStatus status, CheckResult result) {}

    @PostMapping("/internal/background-checks/mock/{caseId}")
    public void simulate(@PathVariable("caseId") String caseId, @RequestBody Simulate body) {
        if (!local) {
            throw new ApplicationException(ApplicationErrorCodes.BACKGROUND_CHECK_NOT_FOUND, HttpStatus.NOT_FOUND, "Not found");
        }
        if (body.status() == null) {
            throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, "status is required");
        }
        try {
            mock.simulate(caseId, body.status(), body.result());
        } catch (BackgroundCheckProvider.ProviderException e) {
            throw new ApplicationException(ApplicationErrorCodes.BACKGROUND_CHECK_NOT_FOUND, HttpStatus.NOT_FOUND, "Unknown case");
        }
        service.sync(MockBackgroundCheckProvider.KEY, caseId);
    }
}

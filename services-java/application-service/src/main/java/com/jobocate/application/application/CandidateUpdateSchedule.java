package com.jobocate.application.application;

import com.jobocate.platform.tenant.TenantContext;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * IATS-238: every Monday morning, draft the week's candidate updates for each firm. Drafts only:
 * each one waits for a person in the Review queue.
 */
@Component
@ConditionalOnProperty(prefix = "jobocate.candidate-updates", name = "schedule-enabled", havingValue = "true", matchIfMissing = true)
public class CandidateUpdateSchedule {

    private static final Logger log = LoggerFactory.getLogger(CandidateUpdateSchedule.class);

    private final SubmittalJpaRepository submittals;
    private final CandidateUpdateService updates;

    public CandidateUpdateSchedule(SubmittalJpaRepository submittals, CandidateUpdateService updates) {
        this.submittals = submittals;
        this.updates = updates;
    }

    @Scheduled(cron = "${jobocate.candidate-updates.cron:0 0 9 * * MON}", zone = "${jobocate.candidate-updates.zone:America/Toronto}")
    public void weekly() {
        for (UUID tenant : submittals.findTenantsWithStatusIn(CandidateUpdateService.WITH_CLIENT)) {
            try {
                TenantContext.setCurrentTenant(tenant);
                updates.draftThisWeek(null);
            } catch (RuntimeException e) {
                log.warn("Weekly candidate updates failed for a firm: {}", e.getClass().getSimpleName());
            } finally {
                TenantContext.clear();
            }
        }
    }
}

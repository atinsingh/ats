package com.jobocate.application.integration.bullhorn;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Runs the Bullhorn sync every minute when it is switched on (IATS-244). */
@Component
@ConditionalOnProperty(prefix = "jobocate.bullhorn", name = "enabled", havingValue = "true")
public class BullhornSchedule {

    private final BullhornSyncService sync;

    public BullhornSchedule(BullhornSyncService sync) {
        this.sync = sync;
    }

    @Scheduled(fixedDelayString = "${jobocate.bullhorn.poll-delay-ms:60000}", initialDelayString = "${jobocate.bullhorn.poll-delay-ms:60000}")
    public void poll() {
        sync.run();
    }
}

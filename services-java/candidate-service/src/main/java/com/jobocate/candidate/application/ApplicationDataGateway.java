package com.jobocate.candidate.application;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * What application-service holds on a person (IATS-232): applications, interviews, scorecards,
 * offers, checks and AI drafts. Empty means it could not be asked (not connected, or no answer),
 * and callers must then not act as if the person had no such data.
 */
public interface ApplicationDataGateway {

    record Activity(int openApplications, Instant lastActivityAt) {}

    /** The person's application data in this firm, as a JSON object. */
    Optional<String> personalData(UUID tenantId, UUID candidateId);

    Optional<Activity> activity(UUID tenantId, UUID candidateId);
}

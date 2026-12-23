package com.jobocate.application.application;

import java.util.UUID;

/**
 * IATS-271: a person's name on record in candidate-service, so an initials-only shortlist masks the
 * real name rather than whatever name a browser sent. Asked server to server, for the caller's tenant.
 */
public interface CandidateNames {

    /** Throws when there is no such person in this tenant or candidate-service cannot be asked. */
    String fullName(UUID tenantId, UUID candidateId);
}

package com.jobocate.application.application;

import java.util.UUID;

/**
 * IATS-271: what job-service holds about a client that a shortlist link must respect. The client's
 * own records live in job-service; this asks it, server to server, for the caller's tenant.
 */
public interface ClientSettings {

    enum NameDisplay { FULL, INITIALS }

    /**
     * How the client wants candidates' names shown. Throws when the client is not in this tenant
     * (404) or job-service cannot be asked (503): a link is never made on a guess.
     */
    NameDisplay candidateNameDisplay(UUID tenantId, UUID clientId);
}

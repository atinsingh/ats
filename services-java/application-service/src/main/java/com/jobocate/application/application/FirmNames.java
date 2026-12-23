package com.jobocate.application.application;

import java.util.UUID;

/**
 * IATS-271: the firm's display name, from the tenants table in ats-core-service, for the tenant in
 * the caller's trusted auth. Never taken from a request.
 */
public interface FirmNames {

    /** Throws when ats-core-service cannot say: a link is not made without the firm's own name. */
    String displayName(UUID tenantId);
}

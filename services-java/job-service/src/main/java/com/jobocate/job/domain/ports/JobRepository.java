package com.jobocate.job.domain.ports;

import com.jobocate.job.domain.model.Job;
import com.jobocate.job.domain.model.JobStatus;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface JobRepository {

    Job save(Job job);

    Optional<Job> findByTenantAndId(UUID tenantId, UUID id);

    Optional<Job> findByTenantAndSlug(UUID tenantId, String slug);

    /**
     * Newest first. A null status means every status. Every word of {@code text} must appear in the
     * title, team or place, or in the client name when {@code matchClient}; blank means no text filter. Non-empty {@code ids} keeps
     * only those jobs.
     */
    List<Job> searchByTenant(
            UUID tenantId,
            JobStatus status,
            String text,
            boolean matchClient,
            List<UUID> ids,
            int limit,
            int offset);

    boolean clientExists(UUID tenantId, UUID clientId);

    /** Whether a client contact is recorded as the one who gave this job. */
    boolean hasRequester(UUID tenantId, UUID jobId);
}

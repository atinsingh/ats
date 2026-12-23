package com.jobocate.application.mail;

import java.util.Optional;
import java.util.UUID;

/** A person's CV from candidate-service, for the caller's tenant only (IATS-273). */
public interface ResumeFiles {

    record ResumeFile(String filename, String contentType, byte[] content) {}

    /** Empty when the person has no CV in this tenant. Throws when candidate-service cannot be asked. */
    Optional<ResumeFile> get(UUID tenantId, UUID candidateId, UUID resumeId);
}

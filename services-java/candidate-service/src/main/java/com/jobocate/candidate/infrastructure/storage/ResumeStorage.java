package com.jobocate.candidate.infrastructure.storage;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/** Resume object storage: pre-signed URLs for browsers, and direct puts for trusted server code. */
public interface ResumeStorage {

    UploadTarget createUploadTarget(
            UUID tenantId,
            UUID candidateId,
            UUID resumeId,
            String contentType,
            long contentLengthBytes,
            String originalFilename);

    /**
     * Stores the file bytes server-side and returns the object key. Used when trusted server code
     * (the public apply link, archive import) already holds the file, so no browser upload URL is
     * handed out.
     */
    String putObject(
            UUID tenantId,
            UUID candidateId,
            UUID resumeId,
            String contentType,
            String originalFilename,
            byte[] bytes);

    SignedDownload createDownload(String objectKey, Duration ttl);

    /**
     * The stored bytes, for trusted server code only (IATS-273: a CV attached to a submittal the
     * recruiter sends from Insyght). Never exposed to a browser; callers check tenant and owner first.
     */
    byte[] getObject(String objectKey);

    void deleteObject(String objectKey);

    record UploadTarget(URI uploadUrl, String objectKey, Instant expiresAt) {}

    record SignedDownload(URI url, Instant expiresAt) {}
}

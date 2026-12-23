package com.jobocate.candidate.infrastructure.storage;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;

/**
 * Stand-in storage used in tests / local-dev when S3 isn't configured.
 * Returns deterministic URIs that the upload/download UIs can render but
 * cannot actually upload to — set {@code jobocate.s3.enabled=true} for the
 * real flow.
 */
@Configuration
@ConditionalOnProperty(prefix = "jobocate.s3", name = "enabled", havingValue = "false")
public class InMemoryResumeStorage implements ResumeStorage {

    private final Map<String, byte[]> objects = new ConcurrentHashMap<>();

    @Override
    public UploadTarget createUploadTarget(
            UUID tenantId,
            UUID candidateId,
            UUID resumeId,
            String contentType,
            long contentLengthBytes,
            String originalFilename) {
        String key = "in-memory/" + candidateId + "/" + resumeId + "/" + originalFilename;
        return new UploadTarget(URI.create("about:blank?key=" + key), key, Instant.now().plus(Duration.ofMinutes(15)));
    }

    @Override
    public String putObject(
            UUID tenantId,
            UUID candidateId,
            UUID resumeId,
            String contentType,
            String originalFilename,
            byte[] bytes) {
        String key = "in-memory/" + tenantId + "/" + candidateId + "/" + resumeId + "/" + originalFilename;
        objects.put(key, bytes.clone());
        return key;
    }

    /** The bytes stored under a key, for tests and local checks. */
    public Optional<byte[]> stored(String objectKey) {
        return Optional.ofNullable(objects.get(objectKey)).map(byte[]::clone);
    }

    @Override
    public SignedDownload createDownload(String objectKey, Duration ttl) {
        return new SignedDownload(URI.create("about:blank?key=" + objectKey), Instant.now().plus(ttl == null ? Duration.ofMinutes(5) : ttl));
    }

    @Override
    public byte[] getObject(String objectKey) {
        byte[] b = objects.get(objectKey);
        if (b == null) throw new IllegalStateException("No stored object");
        return b.clone();
    }

    @Override
    public void deleteObject(String objectKey) {
        objects.remove(objectKey);
    }
}

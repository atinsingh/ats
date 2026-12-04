package com.jobocate.candidate.application;

import com.jobocate.candidate.infrastructure.events.ResumeEventPublisher;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeParsedFieldsEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeParsedFieldsJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeParserStatus;
import com.jobocate.candidate.infrastructure.persistence.ResumeProcessedEventEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeProcessedEventJpaRepository;
import com.jobocate.candidate.infrastructure.storage.ResumeStorage;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ResumeService {

    private static final Logger log = LoggerFactory.getLogger(ResumeService.class);

    /** Per-PRD §3.9: PDF, DOC, DOCX. */
    private static final Set<String> ALLOWED_MIME = Set.of(
            "application/pdf",
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

    private static final long MAX_BYTES = 10L * 1024 * 1024;

    private final ResumeJpaRepository resumes;
    private final ResumeParsedFieldsJpaRepository parsedFields;
    private final ResumeProcessedEventJpaRepository processedEvents;
    private final CandidateJpaRepository candidates;
    private final ResumeStorage storage;
    private final ResumeEventPublisher events;
    private TextSketchIndex sketches;
    private TrustReviewService trustReview;

    public ResumeService(
            ResumeJpaRepository resumes,
            ResumeParsedFieldsJpaRepository parsedFields,
            ResumeProcessedEventJpaRepository processedEvents,
            CandidateJpaRepository candidates,
            ResumeStorage storage,
            ResumeEventPublisher events) {
        this.resumes = resumes;
        this.parsedFields = parsedFields;
        this.processedEvents = processedEvents;
        this.candidates = candidates;
        this.storage = storage;
        this.events = events;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setSketches(TextSketchIndex sketches) {
        this.sketches = sketches;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setTrustReview(TrustReviewService trustReview) {
        this.trustReview = trustReview;
    }

    @Transactional
    public ReservedUpload reserveUpload(
            UUID candidateId, String filename, String mimeType, long sizeBytes) {
        UUID tenantId = TenantContext.requireTenant();
        validate(filename, mimeType, sizeBytes);

        CandidateProfileEntity profile = candidates.findById(candidateId)
                .orElseThrow(() -> new ResumeException(ResumeException.Kind.NOT_FOUND, "candidate not found"));
        if (!mayAccess(profile.getTenantId(), candidateId, tenantId)) {
            throw new ResumeException(ResumeException.Kind.NOT_FOUND, "candidate not found");
        }

        UUID resumeId = UUID.randomUUID();
        ResumeStorage.UploadTarget target = storage.createUploadTarget(
                tenantId, candidateId, resumeId, mimeType, sizeBytes, filename);

        ResumeEntity row = new ResumeEntity();
        row.setId(resumeId);
        row.setCandidateProfileId(candidateId);
        row.setTenantId(tenantId);
        row.setOriginalFilename(filename);
        row.setMimeType(mimeType);
        row.setSizeBytes(sizeBytes);
        row.setS3Key(target.objectKey());
        // parser_status defaults to PENDING; row stays in PENDING until finalize().
        resumes.save(row);

        return new ReservedUpload(resumeId, target);
    }

    @Transactional
    public ResumeEntity finalizeUpload(UUID candidateId, UUID resumeId, String versionLabel, boolean setDefault) {
        UUID tenantId = TenantContext.requireTenant();
        ResumeEntity row = ownedResume(tenantId, candidateId, resumeId);
        row.setVersionLabel(versionLabel);
        if (setDefault) {
            resumes.clearDefaultFor(candidateId);
            row.setDefault(true);
        }
        row.markInProgress();
        events.publishResumeUploaded(row);
        return row;
    }

    @Transactional(readOnly = true)
    public List<ResumeEntity> listMine(UUID candidateId) {
        UUID tenantId = TenantContext.requireTenant();
        // List then filter — avoids needing a tenant-aware repository method.
        return resumes.findByCandidateProfileIdOrderByCreatedAtDesc(candidateId).stream()
                .filter(r -> mayAccess(r.getTenantId(), candidateId, tenantId))
                .toList();
    }

    @Transactional(readOnly = true)
    public ResumeEntity get(UUID candidateId, UUID resumeId) {
        return ownedResume(TenantContext.requireTenant(), candidateId, resumeId);
    }

    @Transactional
    public void delete(UUID candidateId, UUID resumeId) {
        UUID tenantId = TenantContext.requireTenant();
        ResumeEntity row = ownedResume(tenantId, candidateId, resumeId);
        // IATS-228: delete the file first. If storage fails, the request fails and the row stays, so
        // the file is never orphaned where erasure can't find it; the person can try again.
        try {
            storage.deleteObject(row.getS3Key());
        } catch (RuntimeException ex) {
            log.warn("Resume storage delete failed: id={} err={}", resumeId, ex.getClass().getSimpleName());
            throw new ResumeException(ResumeException.Kind.STORAGE_FAILURE, "the resume file could not be deleted; try again");
        }
        resumes.delete(row);
        parsedFields.findByResumeId(resumeId).ifPresent(parsedFields::delete);
    }

    @Transactional
    public ResumeStorage.SignedDownload signDownload(UUID candidateId, UUID resumeId) {
        ResumeEntity row = ownedResume(TenantContext.requireTenant(), candidateId, resumeId);
        return storage.createDownload(row.getS3Key(), Duration.ofMinutes(5));
    }

    @Transactional(readOnly = true)
    public Optional<ResumeParsedFieldsEntity> parsedFields(UUID candidateId, UUID resumeId) {
        ownedResume(TenantContext.requireTenant(), candidateId, resumeId);
        return parsedFields.findByResumeId(resumeId);
    }

    /** Called by the internal HTTP endpoint with parser output (no tenant in the callback). */
    @Transactional
    public void recordParsedFields(
            UUID eventId, UUID resumeId, ResumeParsedFieldsEntity proposed, boolean failed, String error) {
        recordParsedFields(eventId, null, resumeId, proposed, failed, error);
    }

    /**
     * Called by the Kafka listener with parser output. When the event names a tenant, it must be the
     * resume's tenant; otherwise the event is dropped so one tenant's parse can't land on another's resume.
     */
    @Transactional
    public void recordParsedFields(
            UUID eventId,
            UUID eventTenantId,
            UUID resumeId,
            ResumeParsedFieldsEntity proposed,
            boolean failed,
            String error) {
        if (eventId != null && processedEvents.existsByEventId(eventId)) {
            log.debug("Resume parser event {} already applied; skipping", eventId);
            return;
        }
        ResumeEntity row = resumes.findById(resumeId).orElse(null);
        if (row == null) {
            log.warn("Parser callback for unknown resume {}", resumeId);
            return;
        }
        if (eventTenantId != null && !eventTenantId.equals(row.getTenantId())) {
            log.warn("Parser event {} tenant does not match resume {}; dropped", eventId, resumeId);
            return;
        }
        if (failed) {
            row.markFailed(error == null ? "parser failure" : error);
        } else {
            row.markParsed(Instant.now());
            proposed.setResumeId(resumeId);
            proposed.setCandidateProfileId(row.getCandidateProfileId());
            parsedFields.save(proposed);
            // IATS-223: fingerprint the text so copied resumes across people can be found.
            if (sketches != null) sketches.store(row.getTenantId(), row.getCandidateProfileId(), resumeId, proposed.getParsedText());
        }
        if (eventId != null) {
            processedEvents.save(new ResumeProcessedEventEntity(eventId, resumeId, Instant.now()));
        }
        // IATS-227: once the parse is committed, work out Trust so the review list sees it today.
        if (!failed && trustReview != null && row.getTenantId() != null) {
            UUID tenant = row.getTenantId();
            UUID candidate = row.getCandidateProfileId();
            if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
                org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                        new org.springframework.transaction.support.TransactionSynchronization() {
                            @Override
                            public void afterCommit() {
                                trustReview.refresh(tenant, candidate);
                            }
                        });
            } else {
                trustReview.refresh(tenant, candidate);
            }
        }
    }

    /** Apply parsed fields onto the candidate profile. */
    @Transactional
    public CandidateProfileEntity applyParsedFields(UUID candidateId, UUID resumeId) {
        UUID tenantId = TenantContext.requireTenant();
        ResumeEntity resume = ownedResume(tenantId, candidateId, resumeId);
        ResumeParsedFieldsEntity parsed = parsedFields.findByResumeId(resume.getId())
                .orElseThrow(() -> new ResumeException(ResumeException.Kind.NOT_FOUND, "parsed fields not available"));
        if (parsed.getReviewStatus() != ResumeParsedFieldsEntity.ReviewStatus.PROPOSED) {
            throw new ResumeException(ResumeException.Kind.ALREADY_REVIEWED, "parsed fields already reviewed");
        }

        CandidateProfileEntity profile = candidates.findById(candidateId)
                .orElseThrow(() -> new ResumeException(ResumeException.Kind.NOT_FOUND, "candidate not found"));

        if (parsed.getFullName() != null && !parsed.getFullName().isBlank()) {
            profile.setFullName(parsed.getFullName());
        }
        if (parsed.getLocationCity() != null) profile.setLocationCity(parsed.getLocationCity());
        if (parsed.getLocationRegion() != null) profile.setLocationRegion(parsed.getLocationRegion());
        if (parsed.getLocationCountry() != null) profile.setLocationCountry(parsed.getLocationCountry());

        parsed.markApplied(Instant.now());
        return profile;
    }

    @Transactional
    public void rejectParsedFields(UUID candidateId, UUID resumeId) {
        ResumeEntity resume = ownedResume(TenantContext.requireTenant(), candidateId, resumeId);
        parsedFields
                .findByResumeId(resume.getId())
                .ifPresent(p -> p.markRejected(Instant.now()));
    }

    private ResumeEntity ownedResume(UUID tenantId, UUID candidateId, UUID resumeId) {
        ResumeEntity row = resumes.findByIdAndCandidateProfileId(resumeId, candidateId)
                .orElseThrow(() -> new ResumeException(ResumeException.Kind.NOT_FOUND, "resume not found"));
        if (!mayAccess(row.getTenantId(), candidateId, tenantId)) {
            throw new ResumeException(ResumeException.Kind.NOT_FOUND, "resume not found");
        }
        return row;
    }

    /**
     * IATS-231: a row belongs to a firm only on an exact tenant match. A row with no tenant (an
     * old self-signup) is reachable only by the person it belongs to, never by any firm's recruiter.
     */
    private boolean mayAccess(UUID rowTenant, UUID candidateId, UUID tenantId) {
        if (rowTenant != null) return rowTenant.equals(tenantId);
        return isSignedInCandidate(candidateId);
    }

    private boolean isSignedInCandidate(UUID candidateId) {
        UUID user = UserContext.currentUserOrNull();
        return user != null
                && candidates.findById(candidateId).map(p -> user.equals(p.getUserId())).orElse(false);
    }

    /**
     * The candidate's own pages name their profile in a header; it must be the signed-in person's
     * profile (IATS-231). Until now any candidate login could name anyone's profile.
     */
    @Transactional(readOnly = true)
    public void requireOwnProfile(UUID candidateId) {
        if (candidateId == null || !isSignedInCandidate(candidateId)) {
            throw new ResumeException(ResumeException.Kind.NOT_FOUND, "candidate not found");
        }
    }

    private static void validate(String filename, String mimeType, long sizeBytes) {
        if (filename == null || filename.isBlank()) {
            throw new ResumeException(ResumeException.Kind.VALIDATION_FAILED, "filename required");
        }
        if (mimeType == null || !ALLOWED_MIME.contains(mimeType)) {
            throw new ResumeException(ResumeException.Kind.UNSUPPORTED_TYPE, "unsupported file type");
        }
        if (sizeBytes <= 0) {
            throw new ResumeException(ResumeException.Kind.VALIDATION_FAILED, "size must be positive");
        }
        if (sizeBytes > MAX_BYTES) {
            throw new ResumeException(ResumeException.Kind.FILE_TOO_LARGE, "max 10 MiB");
        }
    }

    public record ReservedUpload(UUID resumeId, ResumeStorage.UploadTarget target) {}
}

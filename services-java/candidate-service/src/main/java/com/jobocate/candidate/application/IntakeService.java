package com.jobocate.candidate.application;

import com.jobocate.candidate.infrastructure.events.ResumeEventPublisher;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordEntity;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordEntity.ConsentKind;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordEntity.ConsentSource;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeSource;
import com.jobocate.candidate.infrastructure.storage.ResumeStorage;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps every resume the firm receives. Trusted server code (the public apply link, and later
 * apply by email and archive import) hands over the applicant's details and the file; this service
 * finds or creates the applicant's profile in that tenant, stores the file, records where it came
 * from and the notices the applicant agreed to, and asks the parser to read it.
 *
 * <p>The tenant always comes from the caller's server-side lookup (for example the published job),
 * never from anything the applicant typed.
 */
@Service
public class IntakeService {

    private static final long MAX_BYTES = 10L * 1024 * 1024;
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    /** Allowed resume types and the first bytes each file must start with. */
    private static final Map<String, byte[]> SIGNATURES = Map.of(
            "application/pdf", "%PDF".getBytes(StandardCharsets.US_ASCII),
            "application/msword", new byte[] {(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0},
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    new byte[] {'P', 'K', 0x03, 0x04});

    private final CandidateJpaRepository candidates;
    private final ResumeJpaRepository resumes;
    private final ConsentRecordJpaRepository consents;
    private final ResumeStorage storage;
    private final ResumeEventPublisher events;

    public IntakeService(
            CandidateJpaRepository candidates,
            ResumeJpaRepository resumes,
            ConsentRecordJpaRepository consents,
            ResumeStorage storage,
            ResumeEventPublisher events) {
        this.candidates = candidates;
        this.resumes = resumes;
        this.consents = consents;
        this.storage = storage;
        this.events = events;
    }

    @Transactional
    public IntakeResult receive(UUID tenantId, IntakeCommand cmd) {
        Objects.requireNonNull(tenantId, "tenantId");
        String email = required(cmd.email(), "email").toLowerCase(Locale.ROOT);
        if (!EMAIL.matcher(email).matches()) {
            throw invalid("email is not valid");
        }
        String fullName = required(cmd.fullName(), "full name");
        String privacyVersion = required(cmd.privacyNoticeVersion(), "privacy notice version");
        String aiVersion = required(cmd.aiNoticeVersion(), "AI notice version");
        ResumeSource source = cmd.source() == null ? ResumeSource.APPLY_LINK : cmd.source();
        if (source == ResumeSource.CANDIDATE_UPLOAD) {
            throw invalid("candidate uploads use the candidate's own resume endpoints");
        }
        String mimeType = checkFile(cmd.originalFilename(), cmd.mimeType(), cmd.bytes());

        Optional<CandidateProfileEntity> existing = candidates.findByTenantAndEmail(tenantId, email);
        CandidateProfileEntity profile =
                existing.orElseGet(() -> newProfile(tenantId, email, fullName, cmd.phone()));
        if (existing.isPresent() && blank(profile.getPhone()) && !blank(cmd.phone())) {
            profile.setPhone(trimTo(cmd.phone(), 64));
        }

        String sha256 = sha256(cmd.bytes());
        if (cmd.jobId() != null) {
            Optional<ResumeEntity> replay =
                    resumes.findFirstByTenantIdAndCandidateProfileIdAndJobIdAndContentSha256(
                            tenantId, profile.getId(), cmd.jobId(), sha256);
            if (replay.isPresent()) {
                return new IntakeResult(profile.getId(), replay.get().getId(), false, true);
            }
        }

        UUID resumeId = UUID.randomUUID();
        String key;
        try {
            key = storage.putObject(
                    tenantId, profile.getId(), resumeId, mimeType, cmd.originalFilename(), cmd.bytes());
        } catch (RuntimeException ex) {
            throw new ResumeException(ResumeException.Kind.STORAGE_FAILURE, "resume could not be stored");
        }

        Instant now = Instant.now();
        ResumeEntity row = new ResumeEntity();
        row.setId(resumeId);
        row.setCandidateProfileId(profile.getId());
        row.setTenantId(tenantId);
        row.setOriginalFilename(cmd.originalFilename());
        row.setMimeType(mimeType);
        row.setSizeBytes(cmd.bytes().length);
        row.setS3Key(key);
        row.setSource(source);
        row.setSourceDetail(trimTo(cmd.sourceDetail(), 128));
        row.setJobId(cmd.jobId());
        row.setReceivedAt(now);
        row.setContentSha256(sha256);
        row.markInProgress();
        resumes.save(row);

        ConsentSource consentSource =
                source == ResumeSource.IMPORT ? ConsentSource.IMPORT : ConsentSource.APPLY_FLOW;
        consents.save(consent(tenantId, profile, ConsentKind.DATA_PROCESSING_TOS, privacyVersion,
                consentSource, cmd.userAgent(), now));
        consents.save(consent(tenantId, profile, ConsentKind.AI_SCREENING_NOTICE, aiVersion,
                consentSource, cmd.userAgent(), now));

        events.publishResumeUploaded(row);
        return new IntakeResult(profile.getId(), resumeId, existing.isEmpty(), false);
    }

    private CandidateProfileEntity newProfile(
            UUID tenantId, String email, String fullName, String phone) {
        CandidateProfileEntity p = new CandidateProfileEntity();
        p.setId(UUID.randomUUID());
        p.setTenantId(tenantId);
        p.setEmail(email);
        p.setFullName(trimTo(fullName, 512));
        p.setPhone(trimTo(phone, 64));
        // Kept private to the firm; marketplace search needs the person's own opt-in.
        p.setConsentSearchable(false);
        return candidates.save(p);
    }

    private static ConsentRecordEntity consent(
            UUID tenantId,
            CandidateProfileEntity profile,
            ConsentKind kind,
            String version,
            ConsentSource source,
            String userAgent,
            Instant at) {
        ConsentRecordEntity c = new ConsentRecordEntity();
        c.setId(UUID.randomUUID());
        c.setTenantId(tenantId);
        c.setCandidateProfileId(profile.getId());
        c.setUserId(profile.getUserId());
        c.setConsentKind(kind);
        c.setConsentValue(true);
        c.setPolicyVersion(trimTo(version, 64));
        c.setSource(source);
        c.setUserAgent(trimTo(userAgent, 512));
        c.setRecordedAt(at);
        return c;
    }

    /** Returns the checked MIME type, or throws when the file is missing, too big or not a resume. */
    private static String checkFile(String filename, String mimeType, byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw invalid("a resume file is required");
        }
        if (blank(filename)) {
            throw invalid("filename required");
        }
        if (bytes.length > MAX_BYTES) {
            throw new ResumeException(ResumeException.Kind.FILE_TOO_LARGE, "max 10 MiB");
        }
        byte[] signature = mimeType == null ? null : SIGNATURES.get(mimeType);
        if (signature == null || !startsWith(bytes, signature)) {
            throw new ResumeException(
                    ResumeException.Kind.UNSUPPORTED_TYPE, "resume must be a PDF or Word file");
        }
        return mimeType;
    }

    private static boolean startsWith(byte[] bytes, byte[] prefix) {
        if (bytes.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if (bytes[i] != prefix[i]) return false;
        }
        return true;
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private static String required(String value, String name) {
        if (blank(value)) {
            throw invalid(name + " required");
        }
        return value.trim();
    }

    private static boolean blank(String v) {
        return v == null || v.isBlank();
    }

    private static String trimTo(String v, int max) {
        if (v == null) return null;
        String t = v.trim();
        if (t.isEmpty()) return null;
        return t.length() <= max ? t : t.substring(0, max);
    }

    private static ResumeException invalid(String message) {
        return new ResumeException(ResumeException.Kind.VALIDATION_FAILED, message);
    }

    public record IntakeCommand(
            String fullName,
            String email,
            String phone,
            UUID jobId,
            ResumeSource source,
            String sourceDetail,
            String privacyNoticeVersion,
            String aiNoticeVersion,
            String userAgent,
            String originalFilename,
            String mimeType,
            byte[] bytes) {}

    /**
     * @param profileCreated true when this applicant was new to the firm
     * @param replayed true when the same file for the same job was already received, so nothing new
     *     was stored
     */
    public record IntakeResult(
            UUID candidateProfileId, UUID resumeId, boolean profileCreated, boolean replayed) {}
}

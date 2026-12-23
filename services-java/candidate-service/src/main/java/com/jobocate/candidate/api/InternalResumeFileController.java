package com.jobocate.candidate.api;

import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.storage.ResumeStorage;
import java.util.Comparator;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-273: the CV application-service attaches when a recruiter sends a submittal from Insyght.
 * Behind the full internal token on {@code /internal/**} (not a portal route). The resume must
 * belong to that person in the caller's tenant; another firm's, an erased person's, or an unknown
 * resume is 404. Without a resume id the person's default (or newest) resume is used.
 */
@RestController
@RequestMapping("/internal/v1/candidates")
public class InternalResumeFileController {

    static final long MAX_BYTES = 10L * 1024 * 1024;

    private final CandidateJpaRepository candidates;
    private final ResumeJpaRepository resumes;
    private final ResumeStorage storage;

    public InternalResumeFileController(
            CandidateJpaRepository candidates, ResumeJpaRepository resumes, ResumeStorage storage) {
        this.candidates = candidates;
        this.resumes = resumes;
        this.storage = storage;
    }

    @GetMapping("/{id}/resume-file")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> file(
            @RequestHeader("X-Jobocate-Tenant-Id") UUID tenantId,
            @PathVariable("id") UUID candidateId,
            @RequestParam(name = "resumeId", required = false) UUID resumeId) {
        if (candidates.findByTenantIdAndIdAndDeletedAtIsNull(tenantId, candidateId).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Optional<ResumeEntity> found = resumeId != null
                ? resumes.findByIdAndCandidateProfileId(resumeId, candidateId)
                : resumes.findByCandidateProfileIdOrderByCreatedAtDesc(candidateId).stream()
                        .min(Comparator.comparing((ResumeEntity r) -> !r.isDefault()));
        ResumeEntity r = found.filter(x -> tenantId.equals(x.getTenantId())).orElse(null);
        if (r == null) return ResponseEntity.notFound().build();
        if (r.getSizeBytes() > MAX_BYTES) return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE).build();
        byte[] bytes;
        try {
            bytes = storage.getObject(r.getS3Key());
        } catch (RuntimeException e) {
            return ResponseEntity.notFound().build();
        }
        if (bytes.length > MAX_BYTES) return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE).build();
        MediaType type;
        try {
            type = MediaType.parseMediaType(r.getMimeType());
        } catch (RuntimeException e) {
            type = MediaType.APPLICATION_OCTET_STREAM;
        }
        return ResponseEntity.ok()
                .contentType(type)
                // The stored name can be anything a person typed; application-service cleans it again.
                .header("X-Resume-Filename", asciiName(r.getOriginalFilename()))
                .body(bytes);
    }

    /** Only safe ASCII survives in the header; the extension is kept. */
    static String asciiName(String name) {
        String n = name == null ? "" : name.replaceAll("[^A-Za-z0-9._ -]", "_").strip();
        if (n.isEmpty() || n.chars().allMatch(c -> c == '_' || c == '.')) return "cv";
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }
}

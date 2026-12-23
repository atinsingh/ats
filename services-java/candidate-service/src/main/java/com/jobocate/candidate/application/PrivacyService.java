package com.jobocate.candidate.application;

import com.jobocate.candidate.infrastructure.events.AuditRecorder;
import com.jobocate.candidate.infrastructure.persistence.EventOutboxEntity;
import com.jobocate.candidate.infrastructure.persistence.EventOutboxJpaRepository;
import com.jobocate.candidate.infrastructure.storage.ResumeStorage;
import com.jobocate.platform.privacy.NameFold;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Candidate access and deletion requests (IATS-202). Every statement is scoped to the caller's
 * tenant; a request or candidate from another firm is "not found".
 *
 * <p>Erasure deletes every row this service holds on the person and the profile, then the resume
 * files those rows pointed to, all in one transaction, and writes {@code candidate.erased} so other services can remove their copies. The
 * request row keeps only ids, dates and who handled it.
 */
@Service
public class PrivacyService {

    /** PIPEDA, Law 25 and GDPR all expect an answer within about 30 days. */
    public static final Duration RESPONSE_WINDOW = Duration.ofDays(30);

    private static final Logger log = LoggerFactory.getLogger(PrivacyService.class);

    private final NamedParameterJdbcTemplate jdbc;
    private final ResumeStorage storage;
    private final EventOutboxJpaRepository outbox;
    private final AuditRecorder audit;
    private final String candidateEventsTopic;
    private final NameFold.Fingerprinter fingerprints;

    public PrivacyService(
            NamedParameterJdbcTemplate jdbc,
            ResumeStorage storage,
            EventOutboxJpaRepository outbox,
            AuditRecorder audit,
            @Value("${jobocate.kafka.candidate-events-topic:jobocate.candidate.events}") String candidateEventsTopic,
            @Value("${jobocate.erasure-key:}") String erasureKey) {
        this.fingerprints = NameFold.Fingerprinter.fromBase64(erasureKey);
        if (fingerprints == null) {
            log.warn("JOBOCATE_ERASURE_KEY is not set: candidate.erased events carry no fingerprints, so mail"
                    + " that no submittal claimed is not erased early (it is purged on its 90-day schedule).");
        }
        this.audit = audit;
        this.jdbc = jdbc;
        this.storage = storage;
        this.outbox = outbox;
        this.candidateEventsTopic = candidateEventsTopic;
    }

    private ApplicationDataGateway applicationData;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setApplicationData(ApplicationDataGateway applicationData) {
        this.applicationData = applicationData;
    }

    public enum Kind { ACCESS, DELETION }

    public record CreateCommand(UUID candidateProfileId, Kind kind, String requesterContact, String note, Instant receivedAt) {}

    public record PrivacyRequest(
            UUID id,
            UUID candidateProfileId,
            String candidateName,
            String kind,
            String status,
            String requesterContact,
            String note,
            Instant receivedAt,
            Instant dueAt,
            Instant completedAt) {}

    @Transactional
    public PrivacyRequest create(UUID tenantId, UUID userId, CreateCommand cmd) {
        if (cmd.candidateProfileId() == null || cmd.kind() == null) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "candidateProfileId and kind are required");
        }
        if (cmd.note() != null && cmd.note().length() > 1000) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "note is longer than 1000 characters");
        }
        Integer found = jdbc.queryForObject(
                "SELECT count(*) FROM candidate_profiles WHERE id = :c AND tenant_id = :t AND deleted_at IS NULL",
                params(tenantId).addValue("c", cmd.candidateProfileId()),
                Integer.class);
        if (found == null || found == 0) {
            throw new PrivacyException(PrivacyException.Kind.CANDIDATE_NOT_FOUND, "candidate not found");
        }
        Instant received = cmd.receivedAt() == null ? Instant.now() : cmd.receivedAt();
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO privacy_requests (id, tenant_id, candidate_profile_id, kind, status, requester_contact,
                    note, received_at, due_at, created_by_user_id)
                VALUES (:id, :t, :c, :kind, 'OPEN', :contact, :note, :received, :due, :user)
                """,
                params(tenantId)
                        .addValue("id", id)
                        .addValue("c", cmd.candidateProfileId())
                        .addValue("kind", cmd.kind().name())
                        .addValue("contact", blankToNull(cmd.requesterContact()))
                        .addValue("note", blankToNull(cmd.note()))
                        .addValue("received", Timestamp.from(received))
                        .addValue("due", Timestamp.from(received.plus(RESPONSE_WINDOW)))
                        .addValue("user", userId));
        audit.record(tenantId, "privacy.request_logged", "privacy_request", id,
                Map.of("kind", cmd.kind().name(), "candidate_id", cmd.candidateProfileId().toString()));
        return get(tenantId, id);
    }

    @Transactional(readOnly = true)
    public List<PrivacyRequest> list(UUID tenantId, String status) {
        String where = status == null ? "" : " AND r.status = :status";
        return jdbc.query(
                SELECT + " WHERE r.tenant_id = :t" + where + " ORDER BY r.status = 'OPEN' DESC, r.due_at ASC",
                params(tenantId).addValue("status", status),
                (rs, i) -> map(rs));
    }

    @Transactional(readOnly = true)
    public PrivacyRequest get(UUID tenantId, UUID id) {
        List<PrivacyRequest> rows = jdbc.query(
                SELECT + " WHERE r.tenant_id = :t AND r.id = :id", params(tenantId).addValue("id", id), (rs, i) -> map(rs));
        if (rows.isEmpty()) {
            throw new PrivacyException(PrivacyException.Kind.NOT_FOUND, "privacy request not found");
        }
        return rows.getFirst();
    }

    /**
     * Everything this service holds on the person in this firm, as one JSON document. Answering an
     * open ACCESS request with the export completes it.
     */
    @Transactional
    public String export(UUID tenantId, UUID userId, UUID requestId) {
        PrivacyRequest req = get(tenantId, requestId);
        if (!Kind.ACCESS.name().equals(req.kind())) {
            throw new PrivacyException(PrivacyException.Kind.WRONG_STATE, "only an access request has an export");
        }
        MapSqlParameterSource p = params(tenantId).addValue("c", req.candidateProfileId());
        Integer present = jdbc.queryForObject(
                "SELECT count(*) FROM candidate_profiles WHERE id = :c AND tenant_id = :t", p, Integer.class);
        if (present == null || present == 0) {
            throw new PrivacyException(PrivacyException.Kind.WRONG_STATE, "this person has already been erased");
        }
        String json = jdbc.queryForObject(
                """
                SELECT jsonb_build_object(
                  'generatedAt', now(),
                  'profile', (SELECT to_jsonb(x) - 'version' FROM candidate_profiles x WHERE x.id = :c AND x.tenant_id = :t),
                  'workExperience', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM candidate_work_experiences x WHERE x.candidate_profile_id = :c AND (x.tenant_id = :t OR x.tenant_id IS NULL)),
                  'education', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM candidate_educations x WHERE x.candidate_profile_id = :c AND (x.tenant_id = :t OR x.tenant_id IS NULL)),
                  'certifications', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM candidate_certifications x WHERE x.candidate_profile_id = :c AND (x.tenant_id = :t OR x.tenant_id IS NULL)),
                  'resumes', (SELECT coalesce(jsonb_agg(to_jsonb(x) - 's3_key'), '[]') FROM resumes x WHERE x.candidate_profile_id = :c AND x.tenant_id = :t),
                  'resumeVariants', (SELECT coalesce(jsonb_agg(to_jsonb(x) - 's3_key'), '[]') FROM resume_variants x WHERE x.candidate_profile_id = :c AND (x.tenant_id = :t OR x.tenant_id IS NULL)),
                  'resumeParsedFields', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM resume_parsed_fields x WHERE x.resume_id IN (SELECT id FROM resumes WHERE candidate_profile_id = :c AND tenant_id = :t)),
                  'consentRecords', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM consent_records x WHERE x.candidate_profile_id = :c AND x.tenant_id = :t)
                )::text
                """,
                p,
                String.class);
        // IATS-232: applications, interviews, scorecards, offers, checks and AI drafts live in
        // application-service. Without them the answer is incomplete, so the request stays open.
        java.util.Optional<String> apps = applicationData == null
                ? java.util.Optional.empty()
                : applicationData.personalData(tenantId, req.candidateProfileId());
        String part = apps.orElse(
                "{\"status\":\"NOT_COLLECTED\",\"note\":\"Applications, interviews, scorecards, offers, checks and AI drafts"
                        + " could not be collected. The request stays open; export again.\"}");
        json = json.substring(0, json.lastIndexOf('}')) + ", \"applicationData\": " + part + "}";
        if (apps.isPresent() && "OPEN".equals(req.status())) {
            complete(tenantId, userId, requestId);
        }
        audit.record(tenantId, "privacy.export", "privacy_request", requestId,
                Map.of("candidate_id", req.candidateProfileId().toString()));
        return json;
    }

    /** Erases the person from this firm. Tenant admins only (enforced in SecurityConfig). */
    @Transactional
    public PrivacyRequest erase(UUID tenantId, UUID userId, UUID requestId) {
        PrivacyRequest req = get(tenantId, requestId);
        if (!Kind.DELETION.name().equals(req.kind()) || !"OPEN".equals(req.status())) {
            throw new PrivacyException(PrivacyException.Kind.WRONG_STATE, "only an open deletion request can be erased");
        }
        int files = eraseCandidate(tenantId, userId, req.candidateProfileId());
        audit.record(tenantId, "privacy.erase", "privacy_request", requestId,
                Map.of("candidate_id", req.candidateProfileId().toString(), "files_deleted", files));
        log.info("privacy request {} completed (erased)", requestId);
        return get(tenantId, requestId);
    }

    /**
     * Deletes everything held on one person in this tenant and answers their open requests. Callers
     * check the request or rule first, and run inside a transaction.
     */
    int eraseCandidate(UUID tenantId, UUID userId, UUID candidate) {
        MapSqlParameterSource p = params(tenantId).addValue("c", candidate).addValue("cs", candidate.toString());

        // Lock the profile so a concurrent change to this person waits for the erase to finish.
        // IATS-273: the name and email are read first, only to fingerprint them for the event.
        List<Map<String, Object>> who = jdbc.queryForList(
                "SELECT full_name, email FROM candidate_profiles WHERE id = :c AND tenant_id = :t FOR UPDATE", p);
        String fullName = who.isEmpty() ? null : (String) who.get(0).get("full_name");
        String email = who.isEmpty() ? null : (String) who.get(0).get("email");

        // Child tables have a nullable tenant_id and no foreign keys, so every statement keeps to this
        // tenant (or to rows with no tenant that belong to this tenant's profile).
        String own = "candidate_profile_id = :c AND (tenant_id = :t OR tenant_id IS NULL)";
        String ownResumes = "SELECT id FROM resumes WHERE candidate_profile_id = :c AND tenant_id = :t";
        jdbc.update("DELETE FROM resume_processed_events WHERE resume_id IN (" + ownResumes + ")", p);
        jdbc.update("DELETE FROM resume_parsed_fields WHERE resume_id IN (" + ownResumes + ")", p);
        List<String> keys = new ArrayList<>();
        keys.addAll(jdbc.queryForList("DELETE FROM resume_variants WHERE " + own + " RETURNING s3_key", p, String.class));
        keys.addAll(jdbc.queryForList(
                "DELETE FROM resumes WHERE candidate_profile_id = :c AND tenant_id = :t RETURNING s3_key", p, String.class));
        jdbc.update("DELETE FROM candidate_work_experiences WHERE " + own, p);
        jdbc.update("DELETE FROM candidate_educations WHERE " + own, p);
        jdbc.update("DELETE FROM candidate_certifications WHERE " + own, p);
        jdbc.update("DELETE FROM consent_records WHERE candidate_profile_id = :c AND tenant_id = :t", p);
        // Old resume events carry the original filename, which can contain the person's name.
        jdbc.update("DELETE FROM candidate_event_outbox WHERE tenant_id = :t AND partition_key = :cs AND event_type LIKE 'resume.%'", p);
        jdbc.update("DELETE FROM candidate_profiles WHERE id = :c AND tenant_id = :t", p);
        // Keep proof the requests were answered, without the requester's details. A deletion answers
        // every other open request for the same person too.
        jdbc.update(
                """
                UPDATE privacy_requests SET requester_contact = NULL, note = NULL,
                       status = CASE WHEN status = 'OPEN' THEN 'COMPLETED' ELSE status END,
                       completed_at = coalesce(completed_at, now()),
                       handled_by_user_id = coalesce(handled_by_user_id, :user)
                 WHERE tenant_id = :t AND candidate_profile_id = :c
                """,
                p.addValue("user", userId));

        // Files last, still inside the transaction: the keys are exactly the rows deleted above. If a
        // delete fails, the rows roll back and the request stays open. Deleting a missing object is a
        // no-op in S3, so retrying the erase finishes the job.
        for (String key : keys) {
            if (key == null) continue;
            try {
                storage.deleteObject(key);
            } catch (RuntimeException e) {
                throw new PrivacyException(PrivacyException.Kind.STORAGE_FAILURE, "could not delete a resume file; try again");
            }
        }
        publishErased(tenantId, candidate, fullName, email);
        return (int) keys.stream().filter(java.util.Objects::nonNull).count();
    }

    @Transactional
    public PrivacyRequest decline(UUID tenantId, UUID userId, UUID requestId, String note) {
        PrivacyRequest req = get(tenantId, requestId);
        if (!"OPEN".equals(req.status())) {
            throw new PrivacyException(PrivacyException.Kind.WRONG_STATE, "request is not open");
        }
        if (note == null || note.isBlank() || note.length() > 1000) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "a reason (up to 1000 characters) is required");
        }
        jdbc.update(
                "UPDATE privacy_requests SET status = 'DECLINED', note = :note, completed_at = now(), handled_by_user_id = :user WHERE tenant_id = :t AND id = :id",
                params(tenantId).addValue("id", requestId).addValue("note", note).addValue("user", userId));
        // The reason can name the person, so the audit event carries only the request.
        audit.record(tenantId, "privacy.decline", "privacy_request", requestId,
                Map.of("candidate_id", req.candidateProfileId().toString()));
        return get(tenantId, requestId);
    }

    private void complete(UUID tenantId, UUID userId, UUID requestId) {
        jdbc.update(
                "UPDATE privacy_requests SET status = 'COMPLETED', completed_at = now(), handled_by_user_id = :user WHERE tenant_id = :t AND id = :id",
                params(tenantId).addValue("id", requestId).addValue("user", userId));
        log.info("privacy request {} completed", requestId);
    }

    /**
     * IATS-273: keyed fingerprints only, never the name or address, so application-service can find
     * mail no submittal claimed that names the person. A short or one-word name is "weak": no name
     * fingerprint is sent, only {@code name_weak}, so a name alone never deletes mail. The publisher
     * removes these fields from the outbox row once the event is on Kafka.
     */
    static Map<String, Object> fingerprints(NameFold.Fingerprinter f, UUID tenantId, String fullName, String email) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (f == null) return out;
        out.put("fingerprint_kid", f.kid());
        List<String> words = NameFold.words(fullName);
        if (NameFold.strongName(words)) {
            out.put("name_fingerprint", f.words(tenantId, words));
            out.put("name_words", words.size());
            out.put("first_last_fingerprint", f.firstLast(tenantId, words.get(0), words.get(words.size() - 1)));
        } else if (!words.isEmpty()) {
            out.put("name_weak", true);
        }
        String e = f.email(tenantId, email);
        if (e != null) out.put("email_fingerprint", e);
        return out;
    }

    private void publishErased(UUID tenantId, UUID candidateId, String fullName, String email) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.putAll(fingerprints(fingerprints, tenantId, fullName, email));
        payload.put("type", "CANDIDATE_ERASED");
        payload.put("schema_version", "v1");
        payload.put("tenant_id", tenantId.toString());
        payload.put("candidate_id", candidateId.toString());
        payload.put("emitted_at", Instant.now().toString());
        EventOutboxEntity row = new EventOutboxEntity();
        row.setId(UUID.randomUUID());
        row.setAggregateType("Candidate");
        row.setAggregateId(candidateId);
        row.setTenantId(tenantId);
        row.setEventType("candidate.erased");
        row.setTopic(candidateEventsTopic);
        row.setPartitionKey(candidateId.toString());
        row.setPayload(payload);
        row.setHeaders(new HashMap<>());
        row.setCreatedAt(Instant.now());
        outbox.save(row);
    }

    private static final String SELECT =
            """
            SELECT r.id, r.candidate_profile_id, c.full_name, r.kind, r.status, r.requester_contact, r.note,
                   r.received_at, r.due_at, r.completed_at
              FROM privacy_requests r
              LEFT JOIN candidate_profiles c ON c.id = r.candidate_profile_id AND c.tenant_id = r.tenant_id
            """;

    private static PrivacyRequest map(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new PrivacyRequest(
                rs.getObject("id", UUID.class),
                rs.getObject("candidate_profile_id", UUID.class),
                rs.getString("full_name"),
                rs.getString("kind"),
                rs.getString("status"),
                rs.getString("requester_contact"),
                rs.getString("note"),
                instant(rs.getTimestamp("received_at")),
                instant(rs.getTimestamp("due_at")),
                instant(rs.getTimestamp("completed_at")));
    }

    private static Instant instant(Timestamp ts) {
        return ts == null ? null : ts.toInstant();
    }

    private static MapSqlParameterSource params(UUID tenantId) {
        return new MapSqlParameterSource("t", tenantId);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}

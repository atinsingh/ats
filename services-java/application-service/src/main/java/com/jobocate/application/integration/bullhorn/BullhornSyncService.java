package com.jobocate.application.integration.bullhorn;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.SubmittalChanged;
import com.jobocate.application.application.SubmittalDecisions;
import com.jobocate.application.application.SubmittalService;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Bullhorn two-way sync for submittals (IATS-244, first slice).
 *
 * <ul>
 *   <li><b>Out:</b> when a submittal is approved, updated or withdrawn, it is queued in the same
 *       transaction. The poller then creates the JobSubmission in Bullhorn (once the candidate
 *       and job order are linked) or updates its status.
 *   <li><b>In:</b> the poller reads Bullhorn's entity events. A JobSubmission status change on a
 *       linked submittal is recorded as a client update, exactly as if the recruiter had typed it.
 *   <li><b>No echo:</b> each link keeps the last status word both sides agreed, so a change is
 *       never sent back to where it came from.
 * </ul>
 *
 * Candidate, JobOrder and Placement events are counted but not yet applied: they belong to the
 * candidate and job services and come in the next slice. Bullhorn is never asked to delete.
 */
@Service
public class BullhornSyncService {

    private static final Logger log = LoggerFactory.getLogger(BullhornSyncService.class);

    static final List<String> WATCHED = List.of("JobSubmission", "Placement", "Candidate", "JobOrder");
    static final String NOTE = "Updated in Bullhorn";
    static final int BATCH = 100;

    private final BullhornSettings settings;
    private final BullhornStatusMap statuses;
    private final BullhornLinks links;
    private final SubmittalService submittalService;
    private final SubmittalJpaRepository submittals;
    private final NamedParameterJdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final SubmittalDecisions decisions;
    private BullhornClient client;

    public BullhornSyncService(
            BullhornSettings settings,
            BullhornStatusMap statuses,
            BullhornLinks links,
            SubmittalService submittalService,
            SubmittalJpaRepository submittals,
            NamedParameterJdbcTemplate jdbc,
            PlatformTransactionManager txManager,
            ObjectMapper json,
            SubmittalDecisions decisions) {
        this.decisions = decisions;
        this.settings = settings;
        this.statuses = statuses;
        this.links = links;
        this.submittalService = submittalService;
        this.submittals = submittals;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
        this.json = json;
    }

    private synchronized BullhornClient client() {
        if (client == null) client = new BullhornClient(settings, json);
        return client;
    }

    // ------------------------------------------------------------------ outbound queue

    /** Queues the change inside the transaction that made it, for the configured firm only. */
    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT)
    public void onSubmittalChanged(SubmittalChanged e) {
        if (!settings.enabled() || !e.tenantId().equals(settings.tenantId())) return;
        jdbc.update("""
                INSERT INTO bullhorn_pending (tenant_id, submittal_id) VALUES (:t, :s)
                ON CONFLICT (tenant_id, submittal_id) DO UPDATE SET queued_at = now()
                """, new MapSqlParameterSource().addValue("t", e.tenantId()).addValue("s", e.submittalId()));
    }

    // ------------------------------------------------------------------ run

    public record RunResult(int pushed, int applied, int skipped, String error) {}

    /** One sync pass for the configured firm: send queued changes, then read Bullhorn's events. */
    public synchronized RunResult run() {
        if (!settings.enabled()) return new RunResult(0, 0, 0, "Bullhorn sync is off");
        UUID tenant = settings.tenantId();
        UUID previous = TenantContext.currentTenantOrNull();
        TenantContext.setCurrentTenant(tenant);
        int[] counts = new int[3];
        String error = null;
        try {
            pushPending(tenant, counts);
            pullEvents(tenant, counts);
        } catch (BullhornException e) {
            error = e.getMessage();
            log.warn("Bullhorn sync stopped: {}", e.getMessage());
        } finally {
            saveState(tenant, counts, error);
            if (previous == null) TenantContext.clear();
            else TenantContext.setCurrentTenant(previous);
        }
        return new RunResult(counts[0], counts[1], counts[2], error);
    }

    private void pushPending(UUID tenant, int[] counts) {
        List<UUID> queued = jdbc.queryForList("""
                SELECT submittal_id FROM bullhorn_pending WHERE tenant_id = :t ORDER BY queued_at LIMIT 200
                """, new MapSqlParameterSource("t", tenant), UUID.class);
        for (UUID id : queued) {
            boolean sent = push(tenant, id);
            if (sent) counts[0]++;
            else counts[2]++;
            // A Bullhorn outage throws out of the loop and leaves the rest queued.
            jdbc.update("DELETE FROM bullhorn_pending WHERE tenant_id = :t AND submittal_id = :s",
                    new MapSqlParameterSource().addValue("t", tenant).addValue("s", id));
        }
    }

    /** Sends one submittal's current state. False when there was nothing to send or it can't be linked. */
    boolean push(UUID tenant, UUID submittalId) {
        Optional<SubmittalEntity> found = submittals.findByTenantIdAndId(tenant, submittalId);
        if (found.isEmpty()) return false;
        SubmittalEntity s = found.get();
        Optional<String> word = statuses.toBullhorn(s.getStatus());
        if (word.isEmpty()) return false; // awaiting approval or withdrawn: nothing Bullhorn tracks yet
        Optional<BullhornLinks.Link> link = links.byLocal(tenant, "JobSubmission", submittalId);
        if (link.isPresent()) {
            String last = link.get().lastStatus();
            // Already in step, or Bullhorn's own word already means this status: send nothing.
            if (word.get().equals(last) || statuses.fromBullhorn(last).filter(st -> st == s.getStatus()).isPresent()) {
                return false;
            }
            client().update("JobSubmission", link.get().bullhornId(), Map.of("status", word.get()));
            links.markStatus(tenant, "JobSubmission", submittalId, word.get());
            return true;
        }
        Optional<BullhornLinks.Link> candidate = links.byLocal(tenant, "Candidate", s.getCandidateProfileId());
        Optional<BullhornLinks.Link> job = links.byLocal(tenant, "JobOrder", s.getJobId());
        if (candidate.isEmpty() || job.isEmpty()) return false;
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("candidate", Map.of("id", candidate.get().bullhornId()));
        fields.put("jobOrder", Map.of("id", job.get().bullhornId()));
        fields.put("status", word.get());
        fields.put("dateWebResponse", Instant.now().toEpochMilli());
        long id = client().create("JobSubmission", fields);
        links.put(tenant, "JobSubmission", submittalId, id, word.get());
        return true;
    }

    private void pullEvents(UUID tenant, int[] counts) {
        if (!subscribed(tenant)) {
            client().subscribe(WATCHED);
            jdbc.update("""
                    INSERT INTO bullhorn_sync_state (tenant_id, subscribed_at) VALUES (:t, now())
                    ON CONFLICT (tenant_id) DO UPDATE SET subscribed_at = now()
                    """, new MapSqlParameterSource("t", tenant));
        }
        for (int round = 0; round < 10; round++) {
            BullhornClient.EventBatch batch = client().events(BATCH);
            if (batch.events().isEmpty()) return;
            for (BullhornClient.Event e : batch.events()) {
                if (apply(tenant, e)) counts[1]++;
                else counts[2]++;
            }
            if (batch.requestId() != null) {
                jdbc.update("UPDATE bullhorn_sync_state SET last_request_id = :r WHERE tenant_id = :t",
                        new MapSqlParameterSource().addValue("t", tenant).addValue("r", batch.requestId()));
            }
            if (batch.events().size() < BATCH) return;
        }
    }

    /** Applies one Bullhorn event. False when it is not ours to apply (yet). */
    boolean apply(UUID tenant, BullhornClient.Event e) {
        if (!"JobSubmission".equals(e.entityName())) return false;
        Optional<BullhornLinks.Link> link = links.byRemote(tenant, "JobSubmission", e.entityId());
        if (link.isEmpty()) return false;
        JsonNode js = client().get("JobSubmission", e.entityId(), "id,status");
        if (js == null) return false;
        String word = js.path("status").asText("");
        if (word.isEmpty() || word.equals(link.get().lastStatus())) return false;
        Optional<SubmittalStatus> mapped = statuses.fromBullhorn(word);
        UUID local = link.get().localId();
        if (mapped.isEmpty()) {
            links.markStatus(tenant, "JobSubmission", local, word);
            return false;
        }
        try {
            return Boolean.TRUE.equals(tx.execute(st -> {
                // Record Bullhorn's word first, so the change this queues is not sent back.
                links.markStatus(tenant, "JobSubmission", local, word);
                SubmittalEntity s = submittals.findByTenantIdAndId(tenant, local).orElse(null);
                if (s == null || s.getStatus() == mapped.get()) return false;
                decisions.recordUpdate(local, mapped.get(), null, NOTE,
                        SubmittalDecisions.Channel.other, false, null);
                return true;
            }));
        } catch (ApplicationException ex) {
            // Withdrawn or not yet approved in Insyght: Insyght's state stands.
            return false;
        }
    }

    private boolean subscribed(UUID tenant) {
        List<Instant> at = jdbc.queryForList("SELECT subscribed_at FROM bullhorn_sync_state WHERE tenant_id = :t",
                new MapSqlParameterSource("t", tenant), Instant.class);
        return !at.isEmpty() && at.get(0) != null;
    }

    private void saveState(UUID tenant, int[] counts, String error) {
        jdbc.update("""
                INSERT INTO bullhorn_sync_state (tenant_id, last_run_at, events_applied, events_skipped, last_error)
                VALUES (:t, now(), :a, :s, :e)
                ON CONFLICT (tenant_id) DO UPDATE SET last_run_at = now(),
                    events_applied = bullhorn_sync_state.events_applied + :a,
                    events_skipped = bullhorn_sync_state.events_skipped + :s,
                    last_error = :e
                """, new MapSqlParameterSource().addValue("t", tenant).addValue("a", counts[1])
                .addValue("s", counts[2]).addValue("e", error == null ? null : error.substring(0, Math.min(300, error.length()))));
    }

    // ------------------------------------------------------------------ status

    public record Status(boolean enabled, boolean thisFirm, long links, long pending, Instant lastRunAt,
            long eventsApplied, long eventsSkipped, String lastError) {}

    public Status status(UUID tenant) {
        boolean mine = settings.enabled() && tenant.equals(settings.tenantId());
        Long pending = jdbc.queryForObject("SELECT count(*) FROM bullhorn_pending WHERE tenant_id = :t",
                new MapSqlParameterSource("t", tenant), Long.class);
        List<Status> rows = jdbc.query("""
                SELECT last_run_at, events_applied, events_skipped, last_error FROM bullhorn_sync_state WHERE tenant_id = :t
                """, new MapSqlParameterSource("t", tenant), (rs, i) -> new Status(settings.enabled(), mine,
                links.count(tenant), pending == null ? 0 : pending,
                rs.getTimestamp(1) == null ? null : rs.getTimestamp(1).toInstant(),
                rs.getLong(2), rs.getLong(3), rs.getString(4)));
        return rows.isEmpty()
                ? new Status(settings.enabled(), mine, links.count(tenant), pending == null ? 0 : pending, null, 0, 0, null)
                : rows.get(0);
    }
}

package com.jobocate.application.infrastructure.events;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.CandidateErasureService;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/**
 * Consumes {@code candidate.erased} from {@code jobocate.candidate.events} (IATS-212). The tenant
 * comes from the event, which candidate-service writes from its own trusted auth through the outbox.
 * Other event types on the topic are ignored. A malformed event is logged and dropped.
 */
@Component
@ConditionalOnProperty(prefix = "jobocate.kafka", name = "candidate-erased-consumer-enabled", havingValue = "true", matchIfMissing = true)
public class CandidateErasedListener {

    private static final Logger log = LoggerFactory.getLogger(CandidateErasedListener.class);

    private final CandidateErasureService erasure;
    private final ObjectMapper json;

    public CandidateErasedListener(CandidateErasureService erasure, ObjectMapper json) {
        this.erasure = erasure;
        this.json = json;
    }

    @KafkaListener(
            topics = "${jobocate.kafka.candidate-events-topic:jobocate.candidate.events}",
            groupId = "${jobocate.kafka.candidate-erased-group:jobocate-application-candidate-erasure}",
            autoStartup = "${jobocate.kafka.candidate-erased-autostart:true}")
    public void onMessage(String body) {
        JsonNode root;
        try {
            root = json.readTree(body);
        } catch (Exception e) {
            log.warn("candidate event is not JSON; dropped");
            return;
        }
        if (!"CANDIDATE_ERASED".equals(root.path("type").asText())) {
            return;
        }
        UUID tenant = uuid(root, "tenant_id");
        UUID candidate = uuid(root, "candidate_id");
        if (tenant == null || candidate == null) {
            log.warn("candidate.erased without tenant_id or candidate_id; dropped");
            return;
        }
        // Exceptions propagate so the container retries; erasure is idempotent.
        erasure.erase(tenant, candidate, new CandidateErasureService.Fingerprints(
                root.path("fingerprint_kid").asText(null), root.path("name_fingerprint").asText(null),
                root.path("name_words").asInt(0), root.path("first_last_fingerprint").asText(null),
                root.path("email_fingerprint").asText(null), root.path("name_weak").asBoolean(false)));
    }

    private static UUID uuid(JsonNode root, String field) {
        String v = root.path(field).asText(null);
        if (v == null || v.isBlank()) return null;
        try {
            return UUID.fromString(v);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}

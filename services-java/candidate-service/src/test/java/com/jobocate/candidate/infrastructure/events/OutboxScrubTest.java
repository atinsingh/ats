package com.jobocate.candidate.infrastructure.events;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.candidate.infrastructure.persistence.EventOutboxEntity;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class OutboxScrubTest {

    private static EventOutboxEntity row(String type) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("type", "CANDIDATE_ERASED");
        p.put("candidate_id", "c-1");
        p.put("fingerprint_kid", "abc");
        p.put("name_fingerprint", "n");
        p.put("first_last_fingerprint", "f");
        p.put("email_fingerprint", "e");
        EventOutboxEntity r = new EventOutboxEntity();
        r.setEventType(type);
        r.setPayload(p);
        return r;
    }

    @Test
    void aPublishedErasureEventKeepsIdsButNotFingerprints() {
        EventOutboxEntity r = row("candidate.erased");
        OutboxPublisher.scrubAfterPublish(r);
        assertThat(r.getPayload()).containsKeys("type", "candidate_id", "fingerprint_kid")
                .doesNotContainKeys("name_fingerprint", "first_last_fingerprint", "email_fingerprint");
        EventOutboxEntity other = row("resume.uploaded");
        OutboxPublisher.scrubAfterPublish(other);
        assertThat(other.getPayload()).containsKey("name_fingerprint");
    }
}

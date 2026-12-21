package com.jobocate.candidate.infrastructure.events;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.infrastructure.persistence.EventOutboxEntity;
import com.jobocate.candidate.infrastructure.persistence.EventOutboxJpaRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.PageRequest;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Drains {@code candidate_event_outbox} to Kafka. */
@Component
@ConditionalOnProperty(
        prefix = "jobocate.outbox",
        name = "publisher.enabled",
        havingValue = "true",
        matchIfMissing = true)
@EnableScheduling
public class OutboxPublisher {

    private static final Logger log = LoggerFactory.getLogger(OutboxPublisher.class);

    private final EventOutboxJpaRepository outbox;
    private final KafkaTemplate<String, String> kafka;
    private final ObjectMapper json;
    private final int batchSize;
    private final long maxBackoffSeconds;

    public OutboxPublisher(
            EventOutboxJpaRepository outbox,
            KafkaTemplate<String, String> kafka,
            ObjectMapper json,
            @Value("${jobocate.outbox.batch-size:500}") int batchSize,
            @Value("${jobocate.outbox.max-backoff-seconds:600}") long maxBackoffSeconds) {
        this.outbox = outbox;
        this.kafka = kafka;
        this.json = json;
        this.batchSize = batchSize;
        this.maxBackoffSeconds = maxBackoffSeconds;
    }

    @Scheduled(fixedDelayString = "${jobocate.outbox.poll-delay-ms:1000}")
    @Transactional
    public void drain() {
        List<EventOutboxEntity> due =
                outbox.findDue(Instant.now(), PageRequest.of(0, batchSize));
        if (due.isEmpty()) {
            return;
        }
        // Sent together, then waited for together: one at a time kept an import to 50 a second.
        Map<EventOutboxEntity, CompletableFuture<?>> sent = new LinkedHashMap<>();
        for (EventOutboxEntity row : due) {
            try {
                sent.put(row, kafka.send(row.getTopic(), row.getPartitionKey(), json.writeValueAsString(row.getPayload())));
            } catch (Exception ex) {
                failed(row, ex);
            }
        }
        sent.forEach((row, result) -> {
            try {
                result.get();
                row.markPublished(Instant.now());
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                row.recordFailure("interrupted", nextBackoff(row));
            } catch (Exception ex) {
                failed(row, ex);
            }
        });
    }

    private void failed(EventOutboxEntity row, Exception ex) {
        log.warn("Outbox publish failed: id={} type={} err={}", row.getId(), row.getEventType(), ex.getMessage());
        row.recordFailure(short_(ex), nextBackoff(row));
    }

    private Instant nextBackoff(EventOutboxEntity row) {
        long seconds = Math.min(maxBackoffSeconds, (long) Math.pow(2, row.getAttemptCount()));
        return Instant.now().plus(Duration.ofSeconds(Math.max(1, seconds)));
    }

    private static String short_(Exception ex) {
        String msg = ex.getMessage();
        if (msg == null) {
            return ex.getClass().getName();
        }
        return msg.length() > 1000 ? msg.substring(0, 1000) : msg;
    }
}

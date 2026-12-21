package com.jobocate.candidate.infrastructure.events;

import java.time.Duration;
import java.util.Map;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.common.config.TopicConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.listener.CommonErrorHandler;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.FixedBackOff;

/**
 * IATS-228: the resume topics carry resume text, names and contact details. An erasure request
 * deletes the database rows and the file, but cannot reach a message already in Kafka, so these
 * topics keep messages only for a short time (3 days by default) instead of the broker's default.
 * With spring.kafka.admin.modify-topic-configs on, an existing topic is brought in line at start.
 */
@Configuration
@ConditionalOnProperty(name = "jobocate.kafka.manage-topics", havingValue = "true", matchIfMissing = true)
public class ResumeTopicsConfig {

    static Map<String, String> configs(Duration retention) {
        if (retention.isNegative() || retention.isZero()) {
            throw new IllegalArgumentException("jobocate.kafka.resume-retention must be positive");
        }
        return Map.of(
                TopicConfig.RETENTION_MS_CONFIG, Long.toString(retention.toMillis()),
                TopicConfig.CLEANUP_POLICY_CONFIG, TopicConfig.CLEANUP_POLICY_DELETE,
                // Roll segments daily so old messages can actually be removed on time.
                TopicConfig.SEGMENT_MS_CONFIG, Long.toString(Duration.ofDays(1).toMillis()));
    }

    /** A database that is away for a moment must not cost anyone their resume: try for two minutes. */
    @Bean
    CommonErrorHandler resumeErrorHandler() {
        return new DefaultErrorHandler(new FixedBackOff(2_000, 60));
    }

    @Bean
    NewTopic resumeRawTopic(
            @Value("${jobocate.kafka.resume-raw-topic}") String name,
            @Value("${jobocate.kafka.resume-retention:P3D}") Duration retention) {
        return TopicBuilder.name(name).configs(configs(retention)).build();
    }

    @Bean
    NewTopic resumeParsedTopic(
            @Value("${jobocate.kafka.resume-parsed-topic}") String name,
            @Value("${jobocate.kafka.resume-retention:P3D}") Duration retention) {
        return TopicBuilder.name(name).configs(configs(retention)).build();
    }

    /** Archive imports get several partitions, so more readers can share a million files. */
    static final int BULK_PARTITIONS = 6;

    @Bean
    NewTopic resumeRawBulkTopic(
            @Value("${jobocate.kafka.resume-raw-bulk-topic}") String name,
            @Value("${jobocate.kafka.resume-retention:P3D}") Duration retention) {
        return TopicBuilder.name(name).partitions(BULK_PARTITIONS).configs(configs(retention)).build();
    }

    @Bean
    NewTopic resumeParsedBulkTopic(
            @Value("${jobocate.kafka.resume-parsed-bulk-topic}") String name,
            @Value("${jobocate.kafka.resume-retention:P3D}") Duration retention) {
        return TopicBuilder.name(name).partitions(BULK_PARTITIONS).configs(configs(retention)).build();
    }
}

package com.jobocate.candidate.infrastructure.events;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import org.apache.kafka.clients.admin.NewTopic;
import org.junit.jupiter.api.Test;

class ResumeTopicsConfigTest {

    @Test
    void resumeTopicsKeepMessagesForTheConfiguredTimeOnly() {
        NewTopic parsed = new ResumeTopicsConfig().resumeParsedTopic("jobocate.resume.parsed", Duration.ofDays(3));
        assertThat(parsed.name()).isEqualTo("jobocate.resume.parsed");
        assertThat(parsed.configs())
                .containsEntry("retention.ms", "259200000")
                .containsEntry("cleanup.policy", "delete")
                .containsEntry("segment.ms", "86400000");
        assertThat(new ResumeTopicsConfig().resumeRawTopic("jobocate.resume.raw", Duration.ofHours(12)).configs())
                .containsEntry("retention.ms", "43200000");
    }

    @Test
    void aZeroOrNegativeRetentionIsRefused() {
        assertThatThrownBy(() -> ResumeTopicsConfig.configs(Duration.ZERO)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ResumeTopicsConfig.configs(Duration.ofHours(-1))).isInstanceOf(IllegalArgumentException.class);
    }
}

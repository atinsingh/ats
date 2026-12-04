package com.jobocate.notification.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class LoggingEmailDispatcherTest {

    @Test
    void addressesAreMaskedBeforeTheyReachTheLog() {
        assertThat(LoggingEmailDispatcher.maskEmail("jordan.example@acme.test")).isEqualTo("j***@acme.test");
        assertThat(LoggingEmailDispatcher.maskEmail("not-an-email")).isEqualTo("***");
        assertThat(LoggingEmailDispatcher.maskEmail(null)).isEqualTo("***");
    }
}

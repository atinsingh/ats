package com.jobocate.application.infrastructure.clients;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.domain.ApplicationException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** IATS-271: with no way to ask job-service, no shortlist link is made on a guess. */
class HttpClientSettingsTest {

    @Test
    void failsClosedWhenJobServiceIsNotSetOrCannotBeReached() {
        UUID t = UUID.randomUUID();
        UUID c = UUID.randomUUID();
        assertThatThrownBy(() -> new HttpClientSettings("", "x", new ObjectMapper()).candidateNameDisplay(t, c))
                .isInstanceOf(ApplicationException.class)
                .hasMessageContaining("no link was made");
        // Nothing listens on port 1.
        assertThatThrownBy(() -> new HttpClientSettings("http://127.0.0.1:1", "x", new ObjectMapper()).candidateNameDisplay(t, c))
                .isInstanceOf(ApplicationException.class)
                .hasMessageContaining("no link was made");
    }
}

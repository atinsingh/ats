package com.jobocate.notification.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.notification.application.EmailDispatcher;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class InternalMailControllerTest {

    final List<EmailDispatcher.RawMessage> sent = new ArrayList<>();
    final EmailDispatcher dispatcher = new EmailDispatcher() {
        @Override
        public DispatchResult send(EmailMessage message) {
            return DispatchResult.fail("unused");
        }

        @Override
        public DispatchResult sendRaw(RawMessage message) {
            sent.add(message);
            return DispatchResult.ok("<id@x>");
        }
    };
    final MockMvc mvc = MockMvcBuilders.standaloneSetup(new InternalMailController(dispatcher)).build();

    private String body(String from, String to, String raw) {
        return "{\"envelopeFrom\":\"" + from + "\",\"recipients\":[\"" + to + "\"],\"raw\":\"" + raw + "\"}";
    }

    @Test
    void relaysTheExactBytes() throws Exception {
        byte[] raw = "From: a@reply.acme.test\r\nSubject: x\r\n\r\nhello\r\n".getBytes(StandardCharsets.US_ASCII);
        mvc.perform(post("/internal/v1/mail/raw").contentType(MediaType.APPLICATION_JSON)
                        .content(body("bounce@reply.acme.test", "client@example.test", Base64.getEncoder().encodeToString(raw))))
                .andExpect(status().isAccepted());
        assertThat(sent).hasSize(1);
        assertThat(sent.get(0).content()).isEqualTo(raw);
        assertThat(sent.get(0).recipients()).containsExactly("client@example.test");
    }

    @Test
    void refusesAnEnvelopeThatCouldInjectSmtpCommands() throws Exception {
        String raw = Base64.getEncoder().encodeToString("x".getBytes(StandardCharsets.US_ASCII));
        mvc.perform(post("/internal/v1/mail/raw").contentType(MediaType.APPLICATION_JSON)
                        .content(body("a@b.test\\r\\nRCPT TO:<evil@x.test>", "client@example.test", raw)))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/internal/v1/mail/raw").contentType(MediaType.APPLICATION_JSON)
                        .content(body("a@b.test", "client@example.test>,<evil@x.test", raw)))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/internal/v1/mail/raw").contentType(MediaType.APPLICATION_JSON)
                        .content(body("a@b.test", "client@example.test", "%%%")))
                .andExpect(status().isBadRequest());
        assertThat(sent).isEmpty();
    }

    @Test
    void aRelayFailureIsABadGateway() throws Exception {
        EmailDispatcher failing = new EmailDispatcher() {
            @Override
            public DispatchResult send(EmailMessage message) {
                return DispatchResult.fail("no");
            }
        };
        MockMvc m = MockMvcBuilders.standaloneSetup(new InternalMailController(failing)).build();
        String raw = Base64.getEncoder().encodeToString("x".getBytes(StandardCharsets.US_ASCII));
        m.perform(post("/internal/v1/mail/raw").contentType(MediaType.APPLICATION_JSON)
                        .content(body("a@b.test", "client@example.test", raw)))
                .andExpect(status().isBadGateway());
    }
}

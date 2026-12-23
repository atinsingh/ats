package com.jobocate.notification.api;

import com.jobocate.notification.application.EmailDispatcher;
import com.jobocate.notification.application.EmailDispatcher.DispatchResult;
import com.jobocate.notification.application.EmailDispatcher.RawMessage;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * IATS-273: relays a message application-service has already built and DKIM-signed with the agency's
 * key. Internal token only ({@code /internal/**}, see SecurityConfig). Nothing here reads the body,
 * and only the envelope is checked: this service never decides who a submittal goes to.
 */
@RestController
@RequestMapping("/internal/v1/mail")
public class InternalMailController {

    static final int MAX_RECIPIENTS = 10;
    /** A CV attachment plus the base64 overhead fits well under this. */
    static final int MAX_BYTES = 20 * 1024 * 1024;
    private static final Pattern ADDRESS =
            Pattern.compile("^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$");

    private final EmailDispatcher dispatcher;

    public InternalMailController(EmailDispatcher dispatcher) {
        this.dispatcher = dispatcher;
    }

    public record RawRequest(String envelopeFrom, List<String> recipients, String raw, String correlationId) {}

    @PostMapping("/raw")
    public ResponseEntity<Map<String, String>> raw(@RequestBody RawRequest body) {
        String problem = problem(body);
        if (problem != null) return ResponseEntity.badRequest().body(Map.of("error", problem));
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(body.raw());
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", "raw is not base64"));
        }
        if (bytes.length == 0 || bytes.length > MAX_BYTES) {
            return ResponseEntity.badRequest().body(Map.of("error", "raw is empty or too large"));
        }
        DispatchResult r = dispatcher.sendRaw(new RawMessage(body.envelopeFrom(), body.recipients(), bytes, body.correlationId()));
        if (!r.success()) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(Map.of("error", String.valueOf(r.failureReason())));
        }
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(Map.of("providerMessageId", r.providerMessageId()));
    }

    static String problem(RawRequest b) {
        if (b == null) return "missing body";
        if (!isAddress(b.envelopeFrom())) return "envelopeFrom is not an address";
        if (b.recipients() == null || b.recipients().isEmpty() || b.recipients().size() > MAX_RECIPIENTS) {
            return "between 1 and " + MAX_RECIPIENTS + " recipients";
        }
        for (String r : b.recipients()) if (!isAddress(r)) return "a recipient is not an address";
        if (b.raw() == null || b.raw().length() > MAX_BYTES / 3 * 4 + 4) return "raw is missing or too large";
        if (b.correlationId() != null && b.correlationId().length() > 100) return "correlationId is too long";
        return null;
    }

    static boolean isAddress(String s) {
        return s != null && s.length() <= 254 && ADDRESS.matcher(s).matches() && !s.contains("..");
    }
}

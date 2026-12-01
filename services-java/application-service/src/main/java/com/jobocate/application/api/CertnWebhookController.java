package com.jobocate.application.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckService;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.backgroundcheck.CertnBackgroundCheckProvider;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Set;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Certn webhooks (IATS-231). Public URL, so nothing is trusted until the {@code X-Signature} HMAC
 * (SHA-256 over the raw body, Certn's webhook signing key) matches. Without a signing key every
 * delivery is refused. A delivery never carries results we act on: it only tells us which case
 * changed, and we re-read that case from Certn's API.
 *
 * <ul>
 *   <li>GET answers Certn's endpoint check by echoing {@code challenge} as plain text.
 *   <li>Repeated {@code event_id}s are acknowledged and ignored.
 *   <li>If Certn cannot be read back we answer 503, so Certn retries (about two hours).
 * </ul>
 */
@RestController
@RequestMapping("/webhooks/background-checks/certn")
public class CertnWebhookController {

    private static final Logger log = LoggerFactory.getLogger(CertnWebhookController.class);
    private static final Pattern CHALLENGE = Pattern.compile("^[A-Za-z0-9._~-]{1,256}$");
    private static final Pattern EVENT_ID = Pattern.compile("^[A-Za-z0-9-]{1,128}$");
    private static final Set<String> CASE_EVENTS = Set.of("CASE_STATUS_CHANGED", "CHECK_STATUS_CHANGED", "CASE_REPORT_READY");
    static final int MAX_BODY = 64 * 1024;

    private final BackgroundCheckService service;
    private final ObjectMapper json;
    private final JdbcTemplate jdbc;
    private final byte[] secret;

    public CertnWebhookController(
            BackgroundCheckService service,
            ObjectMapper json,
            JdbcTemplate jdbc,
            @Value("${jobocate.background-checks.certn.webhook-secret:}") String secret) {
        this.service = service;
        this.json = json;
        this.jdbc = jdbc;
        this.secret = secret == null ? new byte[0] : secret.strip().getBytes(StandardCharsets.UTF_8);
    }

    @GetMapping
    public ResponseEntity<String> verify(@RequestParam(name = "challenge", required = false) String challenge) {
        if (challenge == null || !CHALLENGE.matcher(challenge).matches()) {
            return ResponseEntity.badRequest().build();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_PLAIN)
                .header("X-Content-Type-Options", "nosniff")
                .body(challenge);
    }

    @PostMapping(consumes = MediaType.ALL_VALUE)
    public ResponseEntity<Void> receive(
            @RequestHeader(name = "X-Signature", required = false) String signature,
            @RequestBody(required = false) byte[] body) {
        if (secret.length == 0) {
            log.error("Certn webhook refused: no signing key configured");
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
        }
        if (body == null || body.length == 0 || body.length > MAX_BODY || !signed(body, signature)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        JsonNode event;
        try {
            event = json.readTree(body);
        } catch (java.io.IOException e) {
            return ResponseEntity.badRequest().build();
        }
        String eventId = event.path("event_id").asText("");
        String type = event.path("event_type").asText("");
        String caseId = event.path("object_id").asText("");
        if (!EVENT_ID.matcher(eventId).matches()) return ResponseEntity.badRequest().build();
        if (seen(eventId)) return ResponseEntity.ok().build();
        if (CASE_EVENTS.contains(type) && "CASE".equals(event.path("object_type").asText("CASE"))) {
            try {
                if (service.sync(CertnBackgroundCheckProvider.KEY, caseId).isEmpty()) {
                    log.info("Certn webhook for a case not ordered through Insyght; ignored");
                }
            } catch (ApplicationException e) {
                // Could not read the case back from Certn: let Certn retry.
                return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
            }
        }
        jdbc.update(
                "INSERT INTO background_check_webhook_events (provider, event_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
                CertnBackgroundCheckProvider.KEY, eventId);
        return ResponseEntity.ok().build();
    }

    private boolean seen(String eventId) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM background_check_webhook_events WHERE provider = ? AND event_id = ?",
                Integer.class, CertnBackgroundCheckProvider.KEY, eventId);
        return n != null && n > 0;
    }

    /** Constant-time compare of the hex HMAC-SHA256 of the raw body. */
    boolean signed(byte[] body, String header) {
        if (header == null || header.isBlank()) return false;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] expected = HexFormat.of().formatHex(mac.doFinal(body)).getBytes(StandardCharsets.US_ASCII);
            byte[] given = header.strip().toLowerCase().getBytes(StandardCharsets.US_ASCII);
            return MessageDigest.isEqual(expected, given);
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}

package com.jobocate.application.integration.m365;

import com.jobocate.application.application.AiArtifactService;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.events.AuditRecorder;
import com.jobocate.application.infrastructure.persistence.AiArtifactEntity;
import com.jobocate.application.infrastructure.persistence.AiArtifactKind;
import com.jobocate.application.infrastructure.persistence.AiArtifactStatus;
import com.jobocate.application.integration.m365.M365Client.Busy;
import com.jobocate.application.integration.m365.M365Client.M365Exception;
import com.jobocate.application.integration.m365.M365Client.Tokens;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Each recruiter's own Microsoft 365 mailbox and calendar (IATS-249).
 *
 * <ul>
 *   <li>Delegated sign-in: the recruiter consents in Microsoft's own pages; we keep only an
 *       encrypted refresh token, scoped to that recruiter in that tenant.
 *   <li>Mail goes out only for a draft a person has approved, only for candidate-facing email
 *       kinds, once per draft, from the approving recruiter's own mailbox. AI never sends.
 *   <li>Free/busy is read for scheduling; no calendar is written.
 * </ul>
 */
@Service
public class M365Service {

    private static final Logger log = LoggerFactory.getLogger(M365Service.class);
    static final Duration STATE_TTL = Duration.ofMinutes(10);
    static final int MAX_PEOPLE = 20;
    static final Duration MAX_WINDOW = Duration.ofDays(14);
    static final int MAX_SUBJECT = 200;
    private static final Set<AiArtifactKind> SENDABLE = EnumSet.of(AiArtifactKind.CANDIDATE_UPDATE, AiArtifactKind.REJECTION_EMAIL);
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]{2,}$");

    private final M365Settings settings;
    private final M365Client client;
    private final NamedParameterJdbcTemplate jdbc;
    private final AiArtifactService artifacts;
    private final AuditRecorder audit;
    private final TokenCipher cipher;

    public M365Service(
            M365Settings settings,
            M365Client client,
            NamedParameterJdbcTemplate jdbc,
            AiArtifactService artifacts,
            AuditRecorder audit) {
        this.settings = settings;
        this.client = client;
        this.jdbc = jdbc;
        this.artifacts = artifacts;
        this.audit = audit;
        this.cipher = settings.enabled() ? new TokenCipher(settings.tokenKey()) : null;
    }

    public record Status(boolean available, boolean connected, String mailbox, Instant connectedAt) {}

    public Status status(UUID tenant, UUID user) {
        if (!settings.enabled()) return new Status(false, false, null, null);
        return find(tenant, user)
                .map(c -> new Status(true, true, c.mailbox(), c.connectedAt()))
                .orElse(new Status(true, false, null, null));
    }

    /** Microsoft's sign-in address, with a signed state naming this tenant and recruiter. */
    public String connectUrl(UUID tenant, UUID user) {
        requireEnabled();
        String payload = tenant + "|" + user + "|" + Instant.now().plus(STATE_TTL).getEpochSecond();
        String b64 = Base64.getUrlEncoder().withoutPadding().encodeToString(payload.getBytes(StandardCharsets.UTF_8));
        return client.authorizeUrl(b64 + "." + cipher.sign(b64));
    }

    public Status complete(UUID tenant, UUID user, String code, String state) {
        requireEnabled();
        checkState(tenant, user, state);
        if (code == null || code.isBlank() || code.length() > 4096) throw invalidState();
        try {
            Tokens t = client.exchangeCode(code.strip());
            String mailbox = client.mailbox(t.accessToken());
            if (t.refreshToken() == null || t.refreshToken().isBlank() || mailbox.isBlank()) {
                throw new M365Exception("Microsoft did not return a lasting sign-in", false);
            }
            jdbc.update("""
                    INSERT INTO m365_connections (tenant_id, user_id, mailbox, refresh_token_enc)
                    VALUES (:t, :u, :m, :r)
                    ON CONFLICT (tenant_id, user_id) DO UPDATE
                       SET mailbox = EXCLUDED.mailbox, refresh_token_enc = EXCLUDED.refresh_token_enc,
                           connected_at = now(), updated_at = now()
                    """, params(tenant, user).addValue("m", mailbox).addValue("r", cipher.encrypt(t.refreshToken())));
            audit.record(tenant, "m365.connected", "user", user, Map.of());
            return status(tenant, user);
        } catch (M365Exception e) {
            throw failed(e);
        }
    }

    public void disconnect(UUID tenant, UUID user) {
        int n = jdbc.update("DELETE FROM m365_connections WHERE tenant_id = :t AND user_id = :u", params(tenant, user));
        if (n > 0) audit.record(tenant, "m365.disconnected", "user", user, Map.of());
    }

    /**
     * Sends an approved candidate-facing draft from the recruiter's own mailbox, once. The send is
     * claimed first so two clicks cannot send twice; a failed send releases the claim.
     */
    public void sendApproved(UUID tenant, UUID user, UUID artifactId, String to, String subject) {
        requireEnabled();
        String toAddr = to == null ? "" : to.strip();
        String subj = subject == null ? "" : subject.strip();
        if (!EMAIL.matcher(toAddr).matches()) throw invalid("A valid recipient email is required");
        if (subj.isEmpty() || subj.length() > MAX_SUBJECT || subj.contains("\n") || subj.contains("\r")) {
            throw invalid("Give a one-line subject of up to " + MAX_SUBJECT + " characters");
        }
        AiArtifactEntity a = artifacts.get(artifactId);
        if (a.getStatus() != AiArtifactStatus.APPROVED || a.getApprovedByUserId() == null
                || !SENDABLE.contains(a.getKind())
                || a.getOutputText() == null || a.getOutputText().isBlank()) {
            throw new ApplicationException(ApplicationErrorCodes.M365_NOT_SENDABLE, HttpStatus.CONFLICT,
                    "Only an approved candidate email can be sent");
        }
        String access = accessToken(tenant, user);
        try {
            jdbc.update("INSERT INTO m365_sent (tenant_id, artifact_id, user_id) VALUES (:t, :a, :u)",
                    params(tenant, user).addValue("a", artifactId));
        } catch (DuplicateKeyException e) {
            throw new ApplicationException(ApplicationErrorCodes.M365_ALREADY_SENT, HttpStatus.CONFLICT,
                    "This email was already sent");
        }
        try {
            client.sendMail(access, toAddr, subj, a.getOutputText());
        } catch (M365Exception e) {
            jdbc.update("DELETE FROM m365_sent WHERE tenant_id = :t AND artifact_id = :a",
                    params(tenant, user).addValue("a", artifactId));
            throw failed(e);
        }
        // No address or text in the audit trail: the draft and its approval already record what was said.
        audit.record(tenant, "m365.mail_sent", "ai_artifact", artifactId, Map.of("kind", a.getKind().name()));
    }

    /** Which of these drafts have already gone out, so the screen can say Sent. */
    public List<UUID> sent(UUID tenant, List<UUID> artifactIds) {
        if (artifactIds == null || artifactIds.isEmpty()) return List.of();
        if (artifactIds.size() > 100) throw invalid("Ask about 100 drafts at most");
        return jdbc.queryForList("SELECT artifact_id FROM m365_sent WHERE tenant_id = :t AND artifact_id IN (:ids)",
                new MapSqlParameterSource().addValue("t", tenant).addValue("ids", artifactIds), UUID.class);
    }

    public List<Busy> busy(UUID tenant, UUID user, List<String> emails, Instant start, Instant end) {
        requireEnabled();
        if (emails == null || emails.isEmpty() || emails.size() > MAX_PEOPLE) {
            throw invalid("Ask for 1 to " + MAX_PEOPLE + " calendars");
        }
        List<String> clean = emails.stream().map(e -> e == null ? "" : e.strip()).toList();
        if (clean.stream().anyMatch(e -> !EMAIL.matcher(e).matches())) throw invalid("Every calendar needs a valid email");
        if (start == null || end == null || !end.isAfter(start) || Duration.between(start, end).compareTo(MAX_WINDOW) > 0) {
            throw invalid("Pick a window of up to 14 days");
        }
        String access = accessToken(tenant, user);
        try {
            return client.busy(access, clean, start, end);
        } catch (M365Exception e) {
            throw failed(e);
        }
    }

    // ---------------------------------------------------------------- internals

    private record Connection(String mailbox, String refreshEnc, Instant connectedAt) {}

    private Optional<Connection> find(UUID tenant, UUID user) {
        return jdbc.query("SELECT mailbox, refresh_token_enc, connected_at FROM m365_connections WHERE tenant_id = :t AND user_id = :u",
                        params(tenant, user),
                        (rs, i) -> new Connection(rs.getString(1), rs.getString(2), rs.getTimestamp(3).toInstant()))
                .stream().findFirst();
    }

    /** A fresh access token; the rotated refresh token is stored again. */
    private String accessToken(UUID tenant, UUID user) {
        Connection c = find(tenant, user).orElseThrow(() -> new ApplicationException(
                ApplicationErrorCodes.M365_NOT_CONNECTED, HttpStatus.CONFLICT, "Connect your Microsoft 365 mailbox first"));
        String refresh;
        try {
            refresh = cipher.decrypt(c.refreshEnc());
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            // The token key changed: the stored sign-in can no longer be read.
            disconnect(tenant, user);
            throw notConnected();
        }
        try {
            Tokens t = client.refresh(refresh);
            if (!t.refreshToken().equals(refresh)) {
                jdbc.update("UPDATE m365_connections SET refresh_token_enc = :r, updated_at = now() WHERE tenant_id = :t AND user_id = :u",
                        params(tenant, user).addValue("r", cipher.encrypt(t.refreshToken())));
            }
            return t.accessToken();
        } catch (M365Exception e) {
            if (e.reconnect()) {
                disconnect(tenant, user);
                throw notConnected();
            }
            throw failed(e);
        }
    }

    private void checkState(UUID tenant, UUID user, String state) {
        if (state == null) throw invalidState();
        int dot = state.indexOf('.');
        if (dot <= 0 || !cipher.verify(state.substring(0, dot), state.substring(dot + 1))) throw invalidState();
        String[] parts;
        try {
            parts = new String(Base64.getUrlDecoder().decode(state.substring(0, dot)), StandardCharsets.UTF_8).split("\\|");
        } catch (IllegalArgumentException e) {
            throw invalidState();
        }
        if (parts.length != 3 || !parts[0].equals(tenant.toString()) || !parts[1].equals(user.toString())) throw invalidState();
        try {
            if (Instant.now().getEpochSecond() > Long.parseLong(parts[2])) throw invalidState();
        } catch (NumberFormatException e) {
            throw invalidState();
        }
    }

    private void requireEnabled() {
        if (!settings.enabled()) {
            throw new ApplicationException(ApplicationErrorCodes.M365_NOT_CONFIGURED, HttpStatus.CONFLICT,
                    "Microsoft 365 is not set up for this deployment");
        }
    }

    private static MapSqlParameterSource params(UUID tenant, UUID user) {
        return new MapSqlParameterSource().addValue("t", tenant).addValue("u", user);
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }

    private static ApplicationException invalidState() {
        return new ApplicationException(ApplicationErrorCodes.M365_STATE_INVALID, HttpStatus.BAD_REQUEST,
                "The Microsoft sign-in link expired or was not yours. Start again.");
    }

    private static ApplicationException notConnected() {
        return new ApplicationException(ApplicationErrorCodes.M365_NOT_CONNECTED, HttpStatus.CONFLICT,
                "Your Microsoft 365 sign-in expired. Connect your mailbox again.");
    }

    private static ApplicationException failed(M365Exception e) {
        log.warn("m365 call failed: {}", e.getMessage());
        return new ApplicationException(ApplicationErrorCodes.M365_FAILED, HttpStatus.BAD_GATEWAY, e.getMessage());
    }
}

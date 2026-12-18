package com.jobocate.application.integration.m365;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/**
 * Microsoft identity platform and Graph calls (IATS-249), following learn.microsoft.com:
 *
 * <ul>
 *   <li>Authorization code flow: {@code /{directory}/oauth2/v2.0/authorize} then {@code /token}
 *       with {@code authorization_code}, later {@code refresh_token}.
 *   <li>{@code GET /me} for the mailbox address.
 *   <li>{@code POST /me/sendMail} sends as the signed-in recruiter (202, saved to Sent Items).
 *   <li>{@code POST /me/calendar/getSchedule} reads free/busy for up to 20 people.
 * </ul>
 */
@Component
public class M365Client {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final DateTimeFormatter GRAPH_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final ObjectMapper json;
    private final M365Settings settings;

    public M365Client(M365Settings settings, ObjectMapper json) {
        this.settings = settings;
        this.json = json;
    }

    public record Tokens(String accessToken, String refreshToken) {}

    public record Busy(String email, Instant start, Instant end, String status) {}

    /** Thrown for any refusal; {@code reconnect} is true when the stored grant no longer works. */
    public static class M365Exception extends RuntimeException {
        private final boolean reconnect;

        public M365Exception(String message, boolean reconnect) {
            super(message);
            this.reconnect = reconnect;
        }

        public boolean reconnect() { return reconnect; }
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private String oauth(String path) {
        return settings.authorityUrl() + "/" + settings.directory() + "/oauth2/v2.0/" + path;
    }

    public String authorizeUrl(String state) {
        return oauth("authorize")
                + "?client_id=" + enc(settings.clientId())
                + "&response_type=code"
                + "&redirect_uri=" + enc(settings.redirectUri())
                + "&response_mode=query"
                + "&scope=" + enc(M365Settings.SCOPES)
                + "&state=" + enc(state);
    }

    public Tokens exchangeCode(String code) {
        return token(Map.of("grant_type", "authorization_code", "code", code, "redirect_uri", settings.redirectUri()));
    }

    public Tokens refresh(String refreshToken) {
        return token(Map.of("grant_type", "refresh_token", "refresh_token", refreshToken));
    }

    private Tokens token(Map<String, String> grant) {
        Map<String, String> form = new LinkedHashMap<>(grant);
        form.put("client_id", settings.clientId());
        form.put("client_secret", settings.clientSecret());
        form.put("scope", M365Settings.SCOPES);
        String body = form.entrySet().stream().map(e -> enc(e.getKey()) + "=" + enc(e.getValue())).collect(Collectors.joining("&"));
        HttpResponse<String> res = send(HttpRequest.newBuilder(URI.create(oauth("token")))
                .timeout(TIMEOUT)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build());
        JsonNode n = parse(res.body());
        if (res.statusCode() != 200 || !n.hasNonNull("access_token")) {
            // invalid_grant: consent withdrawn, password changed or the token expired. Ask to reconnect.
            boolean reconnect = "invalid_grant".equals(n.path("error").asText(""));
            throw new M365Exception("Microsoft sign-in refused (" + n.path("error").asText("http " + res.statusCode()) + ")", reconnect);
        }
        String refresh = n.path("refresh_token").asText("");
        return new Tokens(n.get("access_token").asText(), refresh.isEmpty() ? grant.get("refresh_token") : refresh);
    }

    /** The mailbox address of the signed-in user. */
    public String mailbox(String accessToken) {
        HttpResponse<String> res = send(graph("/me?$select=mail,userPrincipalName", accessToken).GET().build());
        expect(res, 200, "read your Microsoft profile");
        JsonNode n = parse(res.body());
        String mail = n.path("mail").asText("");
        return mail.isEmpty() ? n.path("userPrincipalName").asText("") : mail;
    }

    public void sendMail(String accessToken, String to, String subject, String text) {
        Map<String, Object> message = Map.of(
                "subject", subject,
                "body", Map.of("contentType", "Text", "content", text),
                "toRecipients", List.of(Map.of("emailAddress", Map.of("address", to))));
        HttpResponse<String> res = send(graph("/me/sendMail", accessToken)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(write(Map.of("message", message, "saveToSentItems", true))))
                .build());
        expect(res, 202, "send the email");
    }

    /** Busy, tentative and away blocks (UTC) for each address between the two times. */
    public List<Busy> busy(String accessToken, List<String> emails, Instant start, Instant end) {
        Map<String, Object> body = Map.of(
                "schedules", emails,
                "startTime", Map.of("dateTime", GRAPH_TIME.format(LocalDateTime.ofInstant(start, ZoneOffset.UTC)), "timeZone", "UTC"),
                "endTime", Map.of("dateTime", GRAPH_TIME.format(LocalDateTime.ofInstant(end, ZoneOffset.UTC)), "timeZone", "UTC"),
                "availabilityViewInterval", 30);
        HttpResponse<String> res = send(graph("/me/calendar/getSchedule", accessToken)
                .header("Content-Type", "application/json")
                .header("Prefer", "outlook.timezone=\"UTC\"")
                .POST(HttpRequest.BodyPublishers.ofString(write(body)))
                .build());
        expect(res, 200, "read calendars");
        List<Busy> out = new ArrayList<>();
        for (JsonNode s : parse(res.body()).path("value")) {
            String who = s.path("scheduleId").asText("");
            for (JsonNode item : s.path("scheduleItems")) {
                String status = item.path("status").asText("busy");
                if ("free".equalsIgnoreCase(status)) continue;
                out.add(new Busy(who, utc(item.path("start")), utc(item.path("end")), status));
            }
        }
        return out;
    }

    private static Instant utc(JsonNode t) {
        String s = t.path("dateTime").asText();
        // Graph returns e.g. 2026-12-07T15:00:00.0000000 in the zone asked for (UTC).
        int dot = s.indexOf('.');
        return LocalDateTime.parse(dot > 0 ? s.substring(0, dot) : s).toInstant(ZoneOffset.UTC);
    }

    private HttpRequest.Builder graph(String path, String accessToken) {
        return HttpRequest.newBuilder(URI.create(settings.graphUrl() + path))
                .timeout(TIMEOUT)
                .header("Authorization", "Bearer " + accessToken);
    }

    private void expect(HttpResponse<String> res, int ok, String what) {
        if (res.statusCode() == ok) return;
        boolean reconnect = res.statusCode() == 401 || res.statusCode() == 403;
        throw new M365Exception("Microsoft 365 could not " + what + " (http " + res.statusCode() + ")", reconnect);
    }

    private HttpResponse<String> send(HttpRequest req) {
        try {
            return http.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new M365Exception("Microsoft 365 could not be reached", false);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new M365Exception("Interrupted", false);
        }
    }

    private JsonNode parse(String body) {
        try {
            return json.readTree(body == null || body.isBlank() ? "{}" : body);
        } catch (IOException e) {
            return json.createObjectNode();
        }
    }

    private String write(Object o) {
        try {
            return json.writeValueAsString(o);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}

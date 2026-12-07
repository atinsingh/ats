package com.jobocate.application.integration.m365;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A stand-in for the Microsoft identity platform and Graph (IATS-249): the token endpoint (code
 * and refresh grants, rotating refresh tokens), {@code /me}, {@code /me/sendMail} and
 * {@code /me/calendar/getSchedule}. Only what the integration uses. Fake credentials only.
 */
public class M365StandIn implements AutoCloseable {

    public static final String CLIENT_ID = "standin-app";
    public static final String CLIENT_SECRET = "standin-secret";
    public static final String MAILBOX = "riley.recruiter@firm.example";

    private final HttpServer server;
    private final ObjectMapper json = new ObjectMapper();
    private final AtomicLong n = new AtomicLong();
    private final Map<String, String> codes = new HashMap<>();
    private volatile String validRefresh;
    private volatile String validAccess;
    public final List<JsonNode> sent = new CopyOnWriteArrayList<>();
    public volatile boolean revoked;

    public M365StandIn() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    public String base() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    /** What Microsoft would put on the redirect after the user consents. */
    public synchronized String issueCode() {
        String code = "code-" + n.incrementAndGet();
        codes.put(code, MAILBOX);
        return code;
    }

    @Override
    public void close() {
        server.stop(0);
    }

    private static Map<String, String> form(String body) {
        Map<String, String> m = new HashMap<>();
        for (String kv : body.split("&")) {
            int i = kv.indexOf('=');
            if (i > 0) m.put(URLDecoder.decode(kv.substring(0, i), StandardCharsets.UTF_8), URLDecoder.decode(kv.substring(i + 1), StandardCharsets.UTF_8));
        }
        return m;
    }

    private synchronized String tokens() throws IOException {
        validAccess = "access-" + n.incrementAndGet();
        validRefresh = "refresh-" + n.incrementAndGet();
        return json.writeValueAsString(Map.of("access_token", validAccess, "refresh_token", validRefresh, "expires_in", 3600));
    }

    private void handle(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        try {
            if (path.endsWith("/oauth2/v2.0/token")) {
                Map<String, String> f = form(body);
                if (!CLIENT_ID.equals(f.get("client_id")) || !CLIENT_SECRET.equals(f.get("client_secret"))) {
                    reply(ex, 401, "{\"error\":\"invalid_client\"}");
                } else if ("authorization_code".equals(f.get("grant_type"))) {
                    boolean ok;
                    synchronized (this) { ok = codes.remove(f.get("code")) != null; }
                    reply(ex, ok ? 200 : 400, ok ? tokens() : "{\"error\":\"invalid_grant\"}");
                } else if ("refresh_token".equals(f.get("grant_type"))) {
                    boolean ok = !revoked && f.get("refresh_token") != null && f.get("refresh_token").equals(validRefresh);
                    reply(ex, ok ? 200 : 400, ok ? tokens() : "{\"error\":\"invalid_grant\"}");
                } else {
                    reply(ex, 400, "{\"error\":\"unsupported_grant_type\"}");
                }
                return;
            }
            String auth = ex.getRequestHeaders().getFirst("Authorization");
            if (auth == null || !auth.equals("Bearer " + validAccess)) {
                reply(ex, 401, "{\"error\":{\"code\":\"InvalidAuthenticationToken\"}}");
                return;
            }
            switch (path) {
                case "/v1.0/me" -> reply(ex, 200, json.writeValueAsString(Map.of("mail", MAILBOX, "userPrincipalName", MAILBOX)));
                case "/v1.0/me/sendMail" -> {
                    sent.add(json.readTree(body));
                    reply(ex, 202, "");
                }
                case "/v1.0/me/calendar/getSchedule" -> {
                    JsonNode req = json.readTree(body);
                    String who = req.path("schedules").get(0).asText();
                    reply(ex, 200, json.writeValueAsString(Map.of("value", List.of(Map.of(
                            "scheduleId", who,
                            "scheduleItems", List.of(
                                    Map.of("status", "busy",
                                            "start", Map.of("dateTime", "2026-12-07T15:00:00.0000000", "timeZone", "UTC"),
                                            "end", Map.of("dateTime", "2026-12-07T16:00:00.0000000", "timeZone", "UTC")),
                                    Map.of("status", "free",
                                            "start", Map.of("dateTime", "2026-12-07T17:00:00.0000000", "timeZone", "UTC"),
                                            "end", Map.of("dateTime", "2026-12-07T18:00:00.0000000", "timeZone", "UTC"))))))));
                }
                default -> reply(ex, 404, "{}");
            }
        } catch (RuntimeException e) {
            reply(ex, 500, "{}");
        }
    }

    private static void reply(HttpExchange ex, int status, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, b.length == 0 ? -1 : b.length);
        if (b.length > 0) ex.getResponseBody().write(b);
        ex.close();
    }
}

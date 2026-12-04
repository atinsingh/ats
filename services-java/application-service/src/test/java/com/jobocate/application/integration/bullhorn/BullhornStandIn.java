package com.jobocate.application.integration.bullhorn;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A stand-in that behaves like Bullhorn's REST API for tests (IATS-244): loginInfo, OAuth
 * authorize (redirect with a code), token (code and refresh grants), REST login giving a
 * BhRestToken and restUrl, JobSubmission create/read/update, and an entity event subscription.
 * Only what the sync uses. Fake credentials only.
 */
public class BullhornStandIn implements AutoCloseable {

    public static final String CLIENT_ID = "standin-client";
    public static final String CLIENT_SECRET = "standin-secret";
    public static final String USER = "api.user";
    public static final String PASSWORD = "standin-password";

    private final HttpServer server;
    private final ObjectMapper json = new ObjectMapper();
    private final AtomicLong ids = new AtomicLong(5000);
    private final AtomicLong requestIds = new AtomicLong(0);
    private final AtomicLong tokens = new AtomicLong(0);
    public final Map<Long, Map<String, Object>> submissions = new ConcurrentHashMap<>();
    public final List<Map<String, Object>> queuedEvents = new ArrayList<>();
    public final List<String> calls = new ArrayList<>();
    private volatile String validRestToken;
    private volatile String validRefresh;
    public volatile boolean subscribed;

    public BullhornStandIn() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    public String base() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    public String loginInfoUrl() {
        return base() + "/rest-services/loginInfo";
    }

    /** Expire the REST session, as Bullhorn does after about ten minutes idle. */
    public void expireSession() {
        validRestToken = "expired";
    }

    /** A change made by someone working in Bullhorn. */
    public synchronized void changeInBullhorn(long id, String status) {
        submissions.get(id).put("status", status);
        queuedEvents.add(Map.of("eventId", "e" + id + status, "entityName", "JobSubmission", "entityId", id,
                "entityEventType", "UPDATED", "updatedProperties", List.of("status")));
    }

    private synchronized void handle(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        Map<String, String> q = query(ex.getRequestURI().getRawQuery());
        String method = ex.getRequestMethod();
        calls.add(method + " " + path);
        try {
            if (path.equals("/rest-services/loginInfo")) {
                send(ex, 200, Map.of("oauthUrl", base() + "/oauth", "restUrl", base() + "/rest-services"));
            } else if (path.equals("/oauth/authorize")) {
                if (CLIENT_ID.equals(q.get("client_id")) && USER.equals(q.get("username"))
                        && PASSWORD.equals(q.get("password")) && "Login".equals(q.get("action"))) {
                    ex.getResponseHeaders().add("Location", "https://example.invalid/callback?code=CODE%3A1&client_id=" + CLIENT_ID);
                    ex.sendResponseHeaders(302, -1);
                } else {
                    send(ex, 200, Map.of("page", "login form"));
                }
            } else if (path.equals("/oauth/token") && method.equals("POST")) {
                boolean client = CLIENT_ID.equals(q.get("client_id")) && CLIENT_SECRET.equals(q.get("client_secret"));
                boolean grant = ("authorization_code".equals(q.get("grant_type")) && "CODE:1".equals(q.get("code")))
                        || ("refresh_token".equals(q.get("grant_type")) && q.get("refresh_token") != null
                                && q.get("refresh_token").equals(validRefresh));
                if (!client || !grant) {
                    send(ex, 400, Map.of("error", "invalid_grant"));
                    return;
                }
                long n = tokens.incrementAndGet();
                validRefresh = "RT" + n;
                send(ex, 200, Map.of("access_token", "AT" + n, "refresh_token", validRefresh, "expires_in", 600));
            } else if (path.equals("/rest-services/login") && method.equals("POST")) {
                String at = q.getOrDefault("access_token", "");
                if (!at.startsWith("AT") || !"2.0".equals(q.get("version"))) {
                    send(ex, 401, Map.of("errorMessage", "bad access token"));
                    return;
                }
                validRestToken = "BH-" + at;
                send(ex, 200, Map.of("BhRestToken", validRestToken, "restUrl", base() + "/rest-services/corp1/"));
            } else if (path.startsWith("/rest-services/corp1/")) {
                String token = ex.getRequestHeaders().getFirst("BhRestToken");
                if (token == null || !token.equals(validRestToken)) {
                    send(ex, 401, Map.of("errorMessage", "Bad 'BhRestToken' or timed-out."));
                    return;
                }
                rest(ex, method, path.substring("/rest-services/corp1/".length()), q);
            } else {
                send(ex, 404, Map.of("errorMessage", "not found"));
            }
        } finally {
            ex.close();
        }
    }

    @SuppressWarnings("unchecked")
    private void rest(HttpExchange ex, String method, String path, Map<String, String> q) throws IOException {
        if (path.equals("entity/JobSubmission") && method.equals("PUT")) {
            Map<String, Object> body = json.readValue(ex.getRequestBody(), Map.class);
            for (String required : List.of("candidate", "jobOrder", "status", "dateWebResponse")) {
                if (!body.containsKey(required)) {
                    send(ex, 400, Map.of("errorMessage", "missing " + required));
                    return;
                }
            }
            long id = ids.incrementAndGet();
            body.put("id", id);
            submissions.put(id, new HashMap<>(body));
            send(ex, 200, Map.of("changedEntityType", "JobSubmission", "changedEntityId", id, "changeType", "INSERT"));
        } else if (path.startsWith("entity/JobSubmission/")) {
            long id = Long.parseLong(path.substring("entity/JobSubmission/".length()));
            Map<String, Object> row = submissions.get(id);
            if (row == null) {
                send(ex, 404, Map.of("errorMessage", "no such entity"));
            } else if (method.equals("GET")) {
                Map<String, Object> data = new LinkedHashMap<>();
                for (String f : q.getOrDefault("fields", "id").split(",")) data.put(f, row.get(f));
                send(ex, 200, Map.of("data", data));
            } else if (method.equals("POST")) {
                row.putAll(json.readValue(ex.getRequestBody(), Map.class));
                send(ex, 200, Map.of("changedEntityType", "JobSubmission", "changedEntityId", id, "changeType", "UPDATE"));
            }
        } else if (path.equals("event/subscription/insyght") && method.equals("PUT")) {
            subscribed = "entity".equals(q.get("type")) && q.getOrDefault("names", "").contains("JobSubmission");
            send(ex, 200, Map.of("subscriptionId", "insyght", "createdOn", System.currentTimeMillis()));
        } else if (path.equals("event/subscription/insyght") && method.equals("GET")) {
            if (!subscribed || queuedEvents.isEmpty()) {
                ex.sendResponseHeaders(200, -1);
                return;
            }
            int max = Integer.parseInt(q.getOrDefault("maxEvents", "100"));
            List<Map<String, Object>> out = new ArrayList<>(queuedEvents.subList(0, Math.min(max, queuedEvents.size())));
            queuedEvents.subList(0, out.size()).clear();
            send(ex, 200, Map.of("requestId", requestIds.incrementAndGet(), "events", out));
        } else {
            send(ex, 404, Map.of("errorMessage", "not in the stand-in: " + method + " " + path));
        }
    }

    private void send(HttpExchange ex, int status, Object body) throws IOException {
        byte[] bytes = json.writeValueAsBytes(body);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        ex.getResponseBody().write(bytes);
    }

    private static Map<String, String> query(String raw) {
        Map<String, String> out = new HashMap<>();
        if (raw == null) return out;
        for (String part : raw.split("&")) {
            int eq = part.indexOf('=');
            if (eq < 0) continue;
            out.put(URLDecoder.decode(part.substring(0, eq), StandardCharsets.UTF_8),
                    URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8));
        }
        return out;
    }

    @Override
    public void close() {
        server.stop(0);
    }
}

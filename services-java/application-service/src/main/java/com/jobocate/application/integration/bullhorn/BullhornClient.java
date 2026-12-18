package com.jobocate.application.integration.bullhorn;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Bullhorn REST API (IATS-244), following bullhorn.github.io/docs:
 *
 * <ol>
 *   <li>{@code GET loginInfo?username=} gives the data centre's {@code oauthUrl} and {@code restUrl}.
 *   <li>{@code GET {oauthUrl}/authorize?...&action=Login&username&password} answers with a redirect
 *       carrying {@code code}.
 *   <li>{@code POST {oauthUrl}/token} swaps the code (or a refresh token) for an access token.
 *   <li>{@code POST {restUrl}/login?version=2.0&access_token=} gives {@code BhRestToken} and the
 *       session's own {@code restUrl}, used for every later call.
 * </ol>
 *
 * A 401 on a REST call logs in again once, using the refresh token. Entity reads, creates
 * ({@code PUT entity/X}) and updates ({@code POST entity/X/id}), and entity event subscriptions
 * ({@code PUT/GET event/subscription/{id}}) are covered. Not a Spring bean: BullhornSyncService
 * owns one per configured firm.
 */
public class BullhornClient {

    private static final Pattern ENTITY = Pattern.compile("^[A-Za-z]{1,40}$");
    private static final Duration TIMEOUT = Duration.ofSeconds(20);

    private final HttpClient http;
    private final ObjectMapper json;
    private final BullhornSettings settings;

    private String oauthUrl;
    private String loginUrl;
    private String restUrl;
    private String restToken;
    private String refreshToken;

    public BullhornClient(BullhornSettings settings, ObjectMapper json) {
        this.settings = settings;
        this.json = json;
        // Redirects are read by hand: the authorization code arrives in the Location header.
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    // ---------------------------------------------------------------- sign-in

    /** Signs in from scratch, or with the refresh token when there is one. */
    public synchronized void connect() {
        if (oauthUrl == null) discover();
        String access;
        if (refreshToken != null) {
            try {
                access = token(Map.of("grant_type", "refresh_token", "refresh_token", refreshToken));
            } catch (BullhornException e) {
                refreshToken = null;
                access = token(Map.of("grant_type", "authorization_code", "code", authorize()));
            }
        } else {
            access = token(Map.of("grant_type", "authorization_code", "code", authorize()));
        }
        JsonNode login = send(HttpRequest.newBuilder(uri(loginUrl + "/login",
                        Map.of("version", "2.0", "access_token", access)))
                .timeout(TIMEOUT)
                .POST(HttpRequest.BodyPublishers.noBody())
                .build(), "login");
        restToken = text(login, "BhRestToken", "login");
        String url = text(login, "restUrl", "login");
        restUrl = url.endsWith("/") ? url : url + "/";
    }

    public synchronized boolean connected() {
        return restToken != null;
    }

    private void discover() {
        JsonNode info = send(HttpRequest.newBuilder(uri(settings.loginInfoUrl(),
                        Map.of("username", settings.username())))
                .timeout(TIMEOUT)
                .GET()
                .build(), "loginInfo");
        oauthUrl = trimSlash(text(info, "oauthUrl", "loginInfo"));
        loginUrl = trimSlash(text(info, "restUrl", "loginInfo"));
    }

    private String authorize() {
        HttpRequest req = HttpRequest.newBuilder(uri(oauthUrl + "/authorize", ordered(
                        "client_id", settings.clientId(),
                        "response_type", "code",
                        "action", "Login",
                        "username", settings.username(),
                        "password", settings.password())))
                .timeout(TIMEOUT)
                .GET()
                .build();
        HttpResponse<String> res = raw(req, "authorize");
        String location = res.headers().firstValue("Location").orElse("");
        String query = location.isEmpty() ? null : URI.create(location).getRawQuery();
        if (query != null) {
            for (String part : query.split("&")) {
                if (part.startsWith("code=")) {
                    return URLDecoder.decode(part.substring(5), StandardCharsets.UTF_8);
                }
            }
        }
        throw new BullhornException("Bullhorn did not return an authorization code; check the API user and password", res.statusCode());
    }

    private String token(Map<String, String> grant) {
        Map<String, String> q = new LinkedHashMap<>(grant);
        q.put("client_id", settings.clientId());
        q.put("client_secret", settings.clientSecret());
        JsonNode tok = send(HttpRequest.newBuilder(uri(oauthUrl + "/token", q))
                .timeout(TIMEOUT)
                .POST(HttpRequest.BodyPublishers.noBody())
                .build(), "token");
        JsonNode refresh = tok.get("refresh_token");
        refreshToken = refresh == null || refresh.isNull() ? null : refresh.asText();
        return text(tok, "access_token", "token");
    }

    // ---------------------------------------------------------------- entities

    /** One entity's fields, or null when Bullhorn has no such record. */
    public JsonNode get(String entity, long id, String fields) {
        checkEntity(entity);
        HttpResponse<String> res = rest("GET", "entity/" + entity + "/" + id, Map.of("fields", fields), null);
        if (res.statusCode() == 404) return null;
        return body(res, "get " + entity).path("data");
    }

    /** Creates an entity and returns its Bullhorn id. */
    public long create(String entity, Map<String, Object> fields) {
        checkEntity(entity);
        JsonNode out = body(rest("PUT", "entity/" + entity, Map.of(), fields), "create " + entity);
        return out.path("changedEntityId").asLong();
    }

    public void update(String entity, long id, Map<String, Object> fields) {
        checkEntity(entity);
        body(rest("POST", "entity/" + entity + "/" + id, Map.of(), fields), "update " + entity);
    }

    // ---------------------------------------------------------------- events

    /** Subscribes (or re-subscribes) to inserts and updates on these entities. Safe to repeat. */
    public void subscribe(List<String> entities) {
        entities.forEach(BullhornClient::checkEntity);
        HttpResponse<String> res = rest("PUT", "event/subscription/" + settings.subscriptionId(), ordered(
                "type", "entity",
                "names", String.join(",", entities),
                "eventTypes", "INSERTED,UPDATED"), null);
        body(res, "subscribe");
    }

    public record Event(String entityName, long entityId, String eventType, List<String> updatedProperties) {}

    public record EventBatch(Long requestId, List<Event> events) {}

    /** The next batch of events. An empty batch has no request id. */
    public EventBatch events(int max) {
        HttpResponse<String> res = rest("GET", "event/subscription/" + settings.subscriptionId(),
                Map.of("maxEvents", String.valueOf(max)), null);
        if (res.body() == null || res.body().isBlank()) return new EventBatch(null, List.of());
        JsonNode node = body(res, "events");
        List<Event> out = new ArrayList<>();
        for (JsonNode e : node.path("events")) {
            List<String> props = new ArrayList<>();
            e.path("updatedProperties").forEach(p -> props.add(p.asText()));
            out.add(new Event(e.path("entityName").asText(), e.path("entityId").asLong(),
                    e.path("entityEventType").asText(), props));
        }
        JsonNode rid = node.get("requestId");
        return new EventBatch(rid == null || rid.isNull() ? null : rid.asLong(), out);
    }

    // ---------------------------------------------------------------- plumbing

    private synchronized HttpResponse<String> rest(String method, String path, Map<String, String> query, Object body) {
        if (restToken == null) connect();
        HttpResponse<String> res = raw(restRequest(method, path, query, body), method + " " + path);
        if (res.statusCode() == 401) {
            restToken = null;
            connect();
            res = raw(restRequest(method, path, query, body), method + " " + path);
        }
        return res;
    }

    private HttpRequest restRequest(String method, String path, Map<String, String> query, Object body) {
        HttpRequest.BodyPublisher pub;
        try {
            pub = body == null
                    ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
        } catch (IOException e) {
            throw new BullhornException("Could not write the request body", 0);
        }
        return HttpRequest.newBuilder(uri(restUrl + path, query))
                .timeout(TIMEOUT)
                .header("BhRestToken", restToken)
                .header("Content-Type", "application/json")
                .method(method, pub)
                .build();
    }

    private HttpResponse<String> raw(HttpRequest req, String what) {
        try {
            return http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new BullhornException("Bullhorn could not be reached (" + what + ")", 0);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BullhornException("Interrupted (" + what + ")", 0);
        }
    }

    private JsonNode send(HttpRequest req, String what) {
        return body(raw(req, what), what);
    }

    private JsonNode body(HttpResponse<String> res, String what) {
        if (res.statusCode() / 100 != 2) {
            throw new BullhornException("Bullhorn refused " + what + " (HTTP " + res.statusCode() + ")", res.statusCode());
        }
        try {
            return json.readTree(res.body() == null || res.body().isBlank() ? "{}" : res.body());
        } catch (IOException e) {
            throw new BullhornException("Bullhorn sent an unreadable answer to " + what, res.statusCode());
        }
    }

    private static String text(JsonNode node, String field, String what) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull() || v.asText().isBlank()) {
            throw new BullhornException("Bullhorn's " + what + " answer had no " + field, 200);
        }
        return v.asText();
    }

    private static void checkEntity(String entity) {
        if (entity == null || !ENTITY.matcher(entity).matches()) {
            throw new IllegalArgumentException("Not a Bullhorn entity name: " + entity);
        }
    }

    private static String trimSlash(String s) {
        return s.endsWith("/") ? s.substring(0, s.length() - 1) : s;
    }

    private static Map<String, String> ordered(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return m;
    }

    static URI uri(String base, Map<String, String> query) {
        if (query.isEmpty()) return URI.create(base);
        StringBuilder sb = new StringBuilder(base).append(base.contains("?") ? '&' : '?');
        boolean first = true;
        for (Map.Entry<String, String> e : query.entrySet()) {
            if (!first) sb.append('&');
            first = false;
            sb.append(URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8))
                    .append('=')
                    .append(URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8));
        }
        return URI.create(sb.toString());
    }
}

package com.jobocate.admin.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.admin.IntegrationTestBase;
import com.jobocate.admin.infrastructure.events.AuditEventListener;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-216: audit events are stored once, and a firm admin reads only their own firm's log. */
@AutoConfigureMockMvc
class AuditEventControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired AuditEventListener listener;
    @Autowired JdbcTemplate db;

    private static String event(UUID id, UUID tenant, String action, String at, String metadata) {
        return """
                {"event_id":"%s","tenant_id":"%s","actor_user_id":"%s","actor_role":"RECRUITER","action":"%s",
                 "entity_type":"candidate","entity_id":"%s","request_id":"req-1","source":"candidate-service",
                 "occurred_at":"%s","metadata":%s}"""
                .formatted(id, tenant, UUID.randomUUID(), action, UUID.randomUUID(), at, metadata);
    }

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant, String roles) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, roles);
    }

    private int count(UUID tenant) {
        return db.queryForObject("SELECT count(*) FROM audit_events WHERE tenant_id = ?", Integer.class, tenant);
    }

    @Test
    void firmAdminSeesOnlyTheirOwnFirmNewestFirstWithFilters() throws Exception {
        UUID t = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        listener.onMessage(event(UUID.randomUUID(), t, "privacy.erase", "2026-11-01T10:00:00Z", "{\"request_kind\":\"ERASURE\"}"));
        listener.onMessage(event(UUID.randomUUID(), t, "privacy.export", "2026-11-02T10:00:00Z", "{}"));
        listener.onMessage(event(UUID.randomUUID(), t, "placement.created", "2026-11-03T10:00:00Z", "{\"count\":1}"));
        listener.onMessage(event(UUID.randomUUID(), other, "privacy.erase", "2026-11-04T10:00:00Z", "{}"));

        mvc.perform(as(get("/api/v1/audit-events"), t, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.events.length()").value(3))
                .andExpect(jsonPath("$.events[0].action").value("placement.created"))
                .andExpect(jsonPath("$.events[0].source").value("candidate-service"))
                .andExpect(jsonPath("$.events[0].metadata.count").value(1))
                .andExpect(jsonPath("$.events[2].metadata.request_kind").value("ERASURE"));

        mvc.perform(as(get("/api/v1/audit-events").param("action", "privacy"), t, "COMPLIANCE_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.events.length()").value(2));
    }

    @Test
    void pagesBackwardsWithoutSkippingEventsThatShareATime() throws Exception {
        UUID t = UUID.randomUUID();
        for (int i = 0; i < 3; i++) {
            listener.onMessage(event(UUID.randomUUID(), t, "privacy.export", "2026-11-05T10:00:00Z", "{}"));
        }
        String first = mvc.perform(as(get("/api/v1/audit-events").param("limit", "2"), t, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.events.length()").value(2))
                .andReturn().getResponse().getContentAsString();
        String before = first.replaceAll(".*\"nextBefore\":\"([^\"]+)\".*", "$1");
        String beforeId = first.replaceAll(".*\"nextBeforeId\":\"([^\"]+)\".*", "$1");
        mvc.perform(as(get("/api/v1/audit-events").param("limit", "2").param("before", before)
                        .param("beforeId", beforeId), t, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.events.length()").value(1))
                .andExpect(jsonPath("$.nextBefore").doesNotExist());
    }

    @Test
    void redeliveryIsStoredOnceAndUnsafeEventsAreDropped() {
        UUID t = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        String ok = event(id, t, "privacy.erase", "2026-11-06T10:00:00Z", "{}");
        listener.onMessage(ok);
        listener.onMessage(ok);
        assertThat(count(t)).isEqualTo(1);

        listener.onMessage("not json");
        listener.onMessage(event(UUID.randomUUID(), t, "Erase Everything", "2026-11-06T10:00:00Z", "{}"));
        listener.onMessage(event(UUID.randomUUID(), t, "privacy.erase", "yesterday", "{}"));
        listener.onMessage(event(UUID.randomUUID(), t, "privacy.erase", "2026-11-06T10:00:00Z",
                "{\"resume\":{\"text\":\"nested objects are refused\"}}"));
        listener.onMessage(event(UUID.randomUUID(), t, "privacy.erase", "2026-11-06T10:00:00Z",
                "{\"note\":\"" + "x".repeat(201) + "\"}"));
        assertThat(count(t)).isEqualTo(1);
    }

    @Test
    void recruitersCannotReadTheAuditLog() throws Exception {
        mvc.perform(as(get("/api/v1/audit-events"), UUID.randomUUID(), "RECRUITER"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/audit-events")).andExpect(status().isUnauthorized());
    }
}

package com.jobocate.application.infrastructure.events;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.application.IntegrationTestBase;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

class CandidateErasedListenerTest extends IntegrationTestBase {

    @Autowired CandidateErasedListener listener;
    @Autowired NamedParameterJdbcTemplate jdbc;

    private final UUID tenant = UUID.randomUUID();
    private final UUID otherTenant = UUID.randomUUID();
    private final UUID person = UUID.randomUUID();
    private final UUID otherPerson = UUID.randomUUID();

    @Test
    void erasesUnplacedApplicationsAndScrubsPlacedOnes() {
        UUID open = application(tenant, person, "Please consider me");
        UUID placed = application(tenant, person, "I would love this role");
        UUID keepOther = application(tenant, otherPerson, "Other person's letter");
        UUID keepTenant = application(otherTenant, person, "Same id, another firm");
        for (UUID a : new UUID[] {open, placed, keepOther, keepTenant}) {
            UUID t = a.equals(keepTenant) ? otherTenant : tenant;
            note(t, a);
            interviewWithFeedback(t, a);
            offer(t, a);
            submittal(t, a, a.equals(keepOther) ? otherPerson : person);
            backgroundCheck(t, a, a.equals(keepOther) ? otherPerson : person);
        }
        placement(tenant, placed, person);
        artifactAbout(tenant, person);
        artifactAbout(otherTenant, person);

        listener.onMessage(event(tenant, person));
        listener.onMessage(event(tenant, person)); // a redelivery changes nothing

        assertThat(count("applications", "id", open)).isZero();
        assertThat(count("offers", "application_id", open)).isZero();
        assertThat(count("submittals", "application_id", open)).isZero();
        assertThat(count("background_check_orders", "application_id", open)).isZero();
        // A placed application keeps its check record; it holds no personal text.
        assertThat(count("background_check_orders", "application_id", placed)).isOne();

        assertThat(count("applications", "id", placed)).isOne();
        assertThat(count("placements", "application_id", placed)).isOne();
        assertThat(text("SELECT cover_letter_text FROM applications WHERE id = :id", placed)).isNull();
        assertThat(text("SELECT notes FROM offers WHERE application_id = :id", placed)).isNull();
        assertThat(text("SELECT latest_note FROM submittals WHERE application_id = :id", placed)).isNull();
        for (String table : new String[] {"application_notes", "interviews", "interview_feedback", "interview_booking_links"}) {
            assertThat(count(table, "application_id", placed)).as(table).isZero();
        }
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM ai_artifacts WHERE subject_entity_id = :c AND tenant_id = :t",
                new MapSqlParameterSource("c", person).addValue("t", tenant), Integer.class)).isZero();

        // Another person in the same firm, and the same id in another firm, are untouched.
        for (UUID a : new UUID[] {keepOther, keepTenant}) {
            assertThat(count("applications", "id", a)).isOne();
            assertThat(count("application_notes", "application_id", a)).isOne();
            assertThat(count("interview_feedback", "application_id", a)).isEqualTo(2);
            assertThat(count("background_check_orders", "application_id", a)).isOne();
            assertThat(text("SELECT cover_letter_text FROM applications WHERE id = :id", a)).isNotNull();
        }
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM ai_artifacts WHERE subject_entity_id = :c AND tenant_id = :t",
                new MapSqlParameterSource("c", person).addValue("t", otherTenant), Integer.class)).isOne();
    }

    @Test
    void ignoresOtherEventsAndMalformedOnes() {
        UUID a = application(tenant, person, "Still here");
        listener.onMessage("{\"type\":\"CANDIDATE_UPDATED\",\"tenant_id\":\"" + tenant + "\",\"candidate_id\":\"" + person + "\"}");
        listener.onMessage("{\"type\":\"CANDIDATE_ERASED\",\"tenant_id\":\"not-a-uuid\",\"candidate_id\":\"" + person + "\"}");
        listener.onMessage("not json");
        assertThat(count("applications", "id", a)).isOne();
    }

    private String event(UUID t, UUID c) {
        return "{\"type\":\"CANDIDATE_ERASED\",\"schema_version\":\"v1\",\"tenant_id\":\"" + t + "\",\"candidate_id\":\"" + c
                + "\",\"emitted_at\":\"2026-11-30T12:00:00Z\"}";
    }

    private UUID application(UUID t, UUID c, String letter) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO applications (id, tenant_id, job_id, candidate_profile_id, status, cover_letter_text) VALUES (:id, :t, :j, :c, 'APPLIED', :l)",
                new MapSqlParameterSource("id", id).addValue("t", t).addValue("j", UUID.randomUUID()).addValue("c", c).addValue("l", letter));
        return id;
    }

    private void note(UUID t, UUID a) {
        jdbc.update(
                "INSERT INTO application_notes (id, application_id, tenant_id, author_user_id, body_md) VALUES (:id, :a, :t, :u, 'Called them')",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("a", a).addValue("t", t).addValue("u", UUID.randomUUID()));
    }

    private void interviewWithFeedback(UUID t, UUID a) {
        UUID i = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO interviews (id, tenant_id, application_id, job_id, type, scheduled_start, scheduled_end)
                VALUES (:id, :t, :a, :j, 'PHONE', now(), now() + interval '1 hour')
                """,
                new MapSqlParameterSource("id", i).addValue("t", t).addValue("a", a).addValue("j", UUID.randomUUID()));
        jdbc.update(
                "INSERT INTO interview_feedback (id, interview_id, application_id, tenant_id, interviewer_user_id, summary) VALUES (:id, :i, :a, :t, :u, 'Strong')",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("i", i).addValue("a", a).addValue("t", t).addValue("u", UUID.randomUUID()));
        jdbc.update(
                "INSERT INTO interview_interviewers (id, tenant_id, interview_id, user_id) VALUES (:id, :t, :i, :u)",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("t", t).addValue("i", i).addValue("u", UUID.randomUUID()));
        UUID guest = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO interview_guest_links (id, tenant_id, interview_id, guest_name, token_hash, expires_at)
                VALUES (:id, :t, :i, 'Dana Lee', :h, now() + interval '7 days')
                """,
                new MapSqlParameterSource("id", guest).addValue("t", t).addValue("i", i)
                        .addValue("h", UUID.randomUUID().toString().replace("-", "")));
        jdbc.update(
                "INSERT INTO interview_feedback (id, interview_id, application_id, tenant_id, guest_link_id, summary) VALUES (:id, :i, :a, :t, :g, 'Client view')",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("i", i).addValue("a", a).addValue("t", t).addValue("g", guest));
        UUID link = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO interview_booking_links (id, tenant_id, application_id, job_id, interview_type, duration_minutes,
                    token_hash, status, expires_at, interview_id, candidate_time_zone)
                VALUES (:id, :t, :a, :j, 'VIDEO', 30, :h, 'BOOKED', now() + interval '1 day', :i, 'America/Toronto')
                """,
                new MapSqlParameterSource("id", link).addValue("t", t).addValue("a", a).addValue("j", UUID.randomUUID())
                        .addValue("h", UUID.randomUUID().toString().replace("-", "")).addValue("i", i));
        jdbc.update(
                "INSERT INTO interview_booking_slots (id, link_id, tenant_id, starts_at) VALUES (:id, :l, :t, now() + interval '2 days')",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("l", link).addValue("t", t));
    }

    private void offer(UUID t, UUID a) {
        jdbc.update(
                "INSERT INTO offers (id, tenant_id, application_id, title, base_salary_cents, currency_code, notes) VALUES (:id, :t, :a, 'Developer', 1, 'CAD', 'Wants remote')",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("t", t).addValue("a", a));
    }

    private void submittal(UUID t, UUID a, UUID c) {
        jdbc.update(
                "INSERT INTO submittals (id, tenant_id, application_id, job_id, candidate_profile_id, latest_note) VALUES (:id, :t, :a, :j, :c, 'Client liked them')",
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("t", t).addValue("a", a).addValue("j", UUID.randomUUID()).addValue("c", c));
    }

    private void backgroundCheck(UUID t, UUID a, UUID c) {
        jdbc.update(
                """
                INSERT INTO background_check_orders
                    (id, tenant_id, application_id, job_id, candidate_profile_id, provider, check_kinds, status, disclosure_version)
                VALUES (:id, :t, :a, :j, :c, 'mock', 'IDENTITY', 'COMPLETE', '2026-12-01')
                """,
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("t", t).addValue("a", a).addValue("j", UUID.randomUUID()).addValue("c", c));
    }

    private void placement(UUID t, UUID a, UUID c) {
        jdbc.update(
                """
                INSERT INTO placements (id, tenant_id, application_id, job_id, candidate_profile_id, start_date, end_date, bill_rate, pay_rate)
                VALUES (:id, :t, :a, :j, :c, current_date, current_date + 90, 95, 70)
                """,
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("t", t).addValue("a", a).addValue("j", UUID.randomUUID()).addValue("c", c));
    }

    private void artifactAbout(UUID t, UUID c) {
        jdbc.update(
                """
                INSERT INTO ai_artifacts (id, tenant_id, kind, subject_entity_type, subject_entity_id, prompt_version, model_version, output_text)
                VALUES (:id, :t, 'CANDIDATE_SUMMARY', 'CANDIDATE_PROFILE', :c, 'p1', 'm1', 'Summary of the person')
                """,
                new MapSqlParameterSource("id", UUID.randomUUID()).addValue("t", t).addValue("c", c));
    }

    private int count(String table, String column, UUID id) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table + " WHERE " + column + " = :id",
                new MapSqlParameterSource("id", id), Integer.class);
    }

    private String text(String sql, UUID id) {
        return jdbc.queryForObject(sql, new MapSqlParameterSource("id", id), String.class);
    }
}

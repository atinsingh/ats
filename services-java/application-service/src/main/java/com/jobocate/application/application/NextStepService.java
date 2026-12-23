package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.platform.security.JobocateAuthentication;
import com.jobocate.platform.security.Role;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What someone promised to do next, and by when (IATS-267). Every query is scoped to the tenant from
 * trusted auth. Nothing here contacts anyone.
 */
@Service
public class NextStepService {

    static final int MAX_BODY = 200;
    static final int MAX_LIST = 200;

    public enum SubjectType { CANDIDATE, CLIENT }

    public record NextStep(
            UUID id, SubjectType subjectType, UUID subjectId, String body, LocalDate dueOn,
            UUID ownerUserId, Instant createdAt, Instant doneAt, UUID doneBy) {}

    /** {@code later}: my open steps due after the day asked about. */
    public record Mine(List<NextStep> due, long later) {}

    public record Holder(UUID userId, long openSteps) {}

    private static final String SELECT = "SELECT n.* FROM next_steps n WHERE n.tenant_id = :t";

    private final NamedParameterJdbcTemplate jdbc;

    public NextStepService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public NextStep add(SubjectType type, UUID subjectId, String body, LocalDate dueOn) {
        UUID me = me();
        if (type == null || subjectId == null) throw invalid("Say who this is about");
        String text = body == null ? "" : body.strip();
        if (text.isEmpty()) throw invalid("Write what happens next");
        if (text.length() > MAX_BODY) throw invalid("A next step can be at most " + MAX_BODY + " characters");
        checkDate(dueOn);
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO next_steps (id, tenant_id, subject_type, subject_id, body, due_on, owner_user_id, created_by)
                VALUES (:id, :t, :type, :subject, :body, :due, :me, :me)
                """,
                p().addValue("id", id).addValue("type", type.name()).addValue("subject", subjectId)
                        .addValue("body", text).addValue("due", dueOn).addValue("me", me));
        return get(id);
    }

    /** Open steps by date, then the five finished last. */
    @Transactional(readOnly = true)
    public List<NextStep> about(SubjectType type, UUID subjectId) {
        return jdbc.query(
                "SELECT * FROM (" + SELECT + """
                 AND n.subject_type = :type AND n.subject_id = :subject AND n.done_at IS NULL
                 ORDER BY n.due_on, n.created_at LIMIT :max) open
                UNION ALL
                SELECT * FROM (""" + SELECT + """
                 AND n.subject_type = :type AND n.subject_id = :subject AND n.done_at IS NOT NULL
                 ORDER BY n.done_at DESC LIMIT 5) done
                """,
                p().addValue("type", type.name()).addValue("subject", subjectId).addValue("max", MAX_LIST),
                NextStepService::row);
    }

    /** Mine that are due by {@code day}, oldest first. */
    @Transactional
    public Mine mine(LocalDate day) {
        UUID me = me();
        MapSqlParameterSource q = p().addValue("me", me).addValue("day", day).addValue("max", MAX_LIST);
        List<NextStep> due = jdbc.query(
                SELECT + " AND n.owner_user_id = :me AND n.done_at IS NULL AND n.due_on <= :day ORDER BY n.due_on, n.created_at LIMIT :max",
                q, NextStepService::row);
        Long later = jdbc.queryForObject(
                "SELECT count(*) FROM next_steps WHERE tenant_id = :t AND owner_user_id = :me AND done_at IS NULL AND due_on > :day",
                q, Long.class);
        return new Mine(due, later == null ? 0 : later);
    }

    @Transactional
    public NextStep move(UUID id, LocalDate dueOn) {
        checkDate(dueOn);
        changeOne("UPDATE next_steps SET due_on = :due WHERE tenant_id = :t AND id = :id AND done_at IS NULL",
                p().addValue("id", id).addValue("due", dueOn));
        return get(id);
    }

    /** Finishing twice keeps who finished it first. */
    @Transactional
    public NextStep finish(UUID id, boolean done) {
        UUID me = me();
        changeOne(
                done
                        ? "UPDATE next_steps SET done_by = CASE WHEN done_at IS NULL THEN :me ELSE done_by END, done_at = coalesce(done_at, now()) WHERE tenant_id = :t AND id = :id"
                        : "UPDATE next_steps SET done_by = NULL, done_at = NULL WHERE tenant_id = :t AND id = :id",
                p().addValue("id", id).addValue("me", me));
        return get(id);
    }

    /** Everyone holding open steps, including people who have since left. */
    @Transactional(readOnly = true)
    public List<Holder> holders() {
        return jdbc.query(
                "SELECT owner_user_id, count(*) AS open_steps FROM next_steps WHERE tenant_id = :t AND done_at IS NULL GROUP BY owner_user_id ORDER BY 2 DESC, 1",
                p(), (rs, n) -> new Holder(rs.getObject("owner_user_id", UUID.class), rs.getLong("open_steps")));
    }

    /** Moves every open step from one person to another. Yours, or anyone's if you run the firm. */
    @Transactional
    public int handOver(UUID from, UUID to) {
        UUID me = me();
        if (from == null || to == null || from.equals(to)) throw invalid("Choose two different people");
        if (!from.equals(me) && !runsTheFirm()) {
            throw new ApplicationException(ApplicationErrorCodes.NEXT_STEP_FORBIDDEN, HttpStatus.FORBIDDEN,
                    "Only a firm admin can hand over someone else's steps");
        }
        MapSqlParameterSource q = p().addValue("from", from).addValue("to", to);
        return jdbc.update(
                "UPDATE next_steps SET owner_user_id = :to WHERE tenant_id = :t AND owner_user_id = :from AND done_at IS NULL", q);
    }

    /**
     * IATS-271: the client asked to interview through their shortlist link, so the submittal's owner
     * gets "Book the interview". One per submittal: the same answer again only refreshes the text of
     * a step not done yet. Runs under the link's tenant, set by the caller from the link row.
     */
    @Transactional
    public void fromClientInterview(UUID submittalId, UUID candidateId, UUID ownerUserId, String body, LocalDate dueOn) {
        jdbc.update(
                """
                INSERT INTO next_steps (id, tenant_id, subject_type, subject_id, body, due_on, owner_user_id, created_by, source_key)
                VALUES (:id, :t, 'CANDIDATE', :subject, :body, :due, :owner, :owner, :key)
                ON CONFLICT (tenant_id, source_key) WHERE source_key IS NOT NULL
                DO UPDATE SET body = EXCLUDED.body WHERE next_steps.done_at IS NULL
                """,
                p().addValue("id", UUID.randomUUID()).addValue("subject", candidateId).addValue("body", body)
                        .addValue("due", dueOn).addValue("owner", ownerUserId).addValue("key", interviewKey(submittalId)));
    }

    /** The client changed their answer from Interview: the booking step goes, unless someone finished it. */
    @Transactional
    public void dropClientInterview(UUID submittalId) {
        jdbc.update("DELETE FROM next_steps WHERE tenant_id = :t AND source_key = :key AND done_at IS NULL",
                p().addValue("key", interviewKey(submittalId)));
    }

    private static String interviewKey(UUID submittalId) {
        return "shortlist-interview:" + submittalId;
    }

    private NextStep get(UUID id) {
        return jdbc.query(SELECT + " AND n.id = :id", p().addValue("id", id), NextStepService::row).stream()
                .findFirst().orElseThrow(NextStepService::notFound);
    }

    private void changeOne(String sql, MapSqlParameterSource q) {
        if (jdbc.update(sql, q) == 0) throw notFound();
    }

    private static MapSqlParameterSource p() {
        return new MapSqlParameterSource("t", TenantContext.requireTenant());
    }

    private static UUID me() {
        UUID me = UserContext.currentUserOrNull();
        if (me == null) throw invalid("A signed-in person is needed");
        return me;
    }

    private static boolean runsTheFirm() {
        return SecurityContextHolder.getContext().getAuthentication() instanceof JobocateAuthentication a
                && (a.hasRole(Role.TENANT_ADMIN) || a.hasRole(Role.SUPER_ADMIN));
    }

    /** The firm's own time zone is not stored yet, so "today" is allowed while it is today anywhere. */
    private static void checkDate(LocalDate day) {
        if (day == null) throw invalid("Choose a date");
        LocalDate today = LocalDate.now(ZoneOffset.ofHours(-12));
        if (day.isBefore(today)) throw invalid("Choose today or a later date");
        if (day.isAfter(today.plusYears(5))) throw invalid("Choose a date in the next five years");
    }

    private static NextStep row(ResultSet rs, int n) throws SQLException {
        Timestamp done = rs.getTimestamp("done_at");
        return new NextStep(rs.getObject("id", UUID.class), SubjectType.valueOf(rs.getString("subject_type")),
                rs.getObject("subject_id", UUID.class), rs.getString("body"), rs.getObject("due_on", LocalDate.class),
                rs.getObject("owner_user_id", UUID.class),
                rs.getTimestamp("created_at").toInstant(), done == null ? null : done.toInstant(),
                rs.getObject("done_by", UUID.class));
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }

    private static ApplicationException notFound() {
        return new ApplicationException(ApplicationErrorCodes.NEXT_STEP_NOT_FOUND, HttpStatus.NOT_FOUND, "Next step not found");
    }
}

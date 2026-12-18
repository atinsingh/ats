package com.jobocate.application.integration.bullhorn;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/** Which Insyght record is which Bullhorn record, per tenant. */
@Repository
public class BullhornLinks {

    public record Link(String entity, UUID localId, long bullhornId, String lastStatus) {}

    private final NamedParameterJdbcTemplate jdbc;

    public BullhornLinks(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Link> byLocal(UUID tenant, String entity, UUID localId) {
        return jdbc.query("""
                SELECT entity, local_id, bullhorn_id, last_status FROM bullhorn_links
                WHERE tenant_id = :t AND entity = :e AND local_id = :l
                """, new MapSqlParameterSource().addValue("t", tenant).addValue("e", entity).addValue("l", localId),
                (rs, i) -> new Link(rs.getString(1), rs.getObject(2, UUID.class), rs.getLong(3), rs.getString(4)))
                .stream().findFirst();
    }

    public Optional<Link> byRemote(UUID tenant, String entity, long bullhornId) {
        return jdbc.query("""
                SELECT entity, local_id, bullhorn_id, last_status FROM bullhorn_links
                WHERE tenant_id = :t AND entity = :e AND bullhorn_id = :b
                """, new MapSqlParameterSource().addValue("t", tenant).addValue("e", entity).addValue("b", bullhornId),
                (rs, i) -> new Link(rs.getString(1), rs.getObject(2, UUID.class), rs.getLong(3), rs.getString(4)))
                .stream().findFirst();
    }

    /** Creates or moves a link. A Bullhorn id already linked to another record is refused. */
    public void put(UUID tenant, String entity, UUID localId, long bullhornId, String lastStatus) {
        jdbc.update("""
                INSERT INTO bullhorn_links (tenant_id, entity, local_id, bullhorn_id, last_status, synced_at)
                VALUES (:t, :e, :l, :b, :s, now())
                ON CONFLICT (tenant_id, entity, local_id)
                DO UPDATE SET bullhorn_id = EXCLUDED.bullhorn_id, last_status = EXCLUDED.last_status, synced_at = now()
                """, new MapSqlParameterSource()
                .addValue("t", tenant).addValue("e", entity).addValue("l", localId)
                .addValue("b", bullhornId).addValue("s", lastStatus));
    }

    public void markStatus(UUID tenant, String entity, UUID localId, String lastStatus) {
        jdbc.update("""
                UPDATE bullhorn_links SET last_status = :s, synced_at = now()
                WHERE tenant_id = :t AND entity = :e AND local_id = :l
                """, new MapSqlParameterSource()
                .addValue("t", tenant).addValue("e", entity).addValue("l", localId).addValue("s", lastStatus));
    }

    public long count(UUID tenant) {
        Long n = jdbc.queryForObject("SELECT count(*) FROM bullhorn_links WHERE tenant_id = :t",
                new MapSqlParameterSource("t", tenant), Long.class);
        return n == null ? 0 : n;
    }
}

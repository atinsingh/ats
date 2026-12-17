package com.jobocate.application.infrastructure.persistence;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ApplicationNoteJpaRepository extends JpaRepository<ApplicationNoteEntity, UUID> {

    /** Team notes plus the reader's own private notes, newest first. */
    @Query(
            """
            SELECT n FROM ApplicationNoteEntity n
             WHERE n.tenantId = :tenant AND n.applicationId = :app AND n.deletedAt IS NULL
               AND (n.visibility = 'TEAM' OR n.authorUserId = :reader)
             ORDER BY n.createdAt DESC
            """)
    List<ApplicationNoteEntity> visibleTo(
            @Param("tenant") UUID tenant, @Param("app") UUID app, @Param("reader") UUID reader);
}

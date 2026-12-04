package com.jobocate.notification.infrastructure.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface NotificationJpaRepository extends JpaRepository<NotificationEntity, UUID> {

    /**
     * IATS-246: a person's notifications for the firm they are signed in to, plus personal ones
     * with no firm. People can belong to more than one firm, so the user id alone is not enough.
     */
    @Query(
            "select n from NotificationEntity n where n.recipientUserId = :user "
                    + "and (n.tenantId = :tenant or n.tenantId is null) order by n.createdAt desc")
    List<NotificationEntity> findForUserInTenant(
            @Param("user") UUID recipientUserId, @Param("tenant") UUID tenantId, Pageable page);

    @Query(
            "select n from NotificationEntity n where n.id = :id and n.recipientUserId = :user "
                    + "and (n.tenantId = :tenant or n.tenantId is null)")
    Optional<NotificationEntity> findOneForUserInTenant(
            @Param("id") UUID id, @Param("user") UUID recipientUserId, @Param("tenant") UUID tenantId);

    @Query(
            "select count(n) from NotificationEntity n "
                    + "where n.recipientUserId = :user and n.type = :type "
                    + "  and n.createdAt > :since")
    long countRecentByType(
            @Param("user") UUID userId,
            @Param("type") NotificationType type,
            @Param("since") java.time.Instant since);
}

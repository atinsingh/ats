package com.jobocate.application.infrastructure.persistence;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InterviewBookingSlotJpaRepository
        extends JpaRepository<InterviewBookingSlotEntity, UUID> {

    List<InterviewBookingSlotEntity> findByLinkIdOrderByStartsAtAsc(UUID linkId);
}

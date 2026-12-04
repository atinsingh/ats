package com.jobocate.application.infrastructure.persistence;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BackgroundCheckSettingsJpaRepository extends JpaRepository<BackgroundCheckSettingsEntity, UUID> {}

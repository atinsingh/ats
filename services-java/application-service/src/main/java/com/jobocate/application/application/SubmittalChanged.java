package com.jobocate.application.application;

import java.util.UUID;

/** Published when a submittal is approved, updated by the client, or withdrawn (IATS-244). */
public record SubmittalChanged(UUID tenantId, UUID submittalId) {}

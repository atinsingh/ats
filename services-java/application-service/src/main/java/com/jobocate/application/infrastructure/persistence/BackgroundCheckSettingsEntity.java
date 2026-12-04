package com.jobocate.application.infrastructure.persistence;

import com.jobocate.platform.persistence.AuditableEntity;
import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** A firm's background check partner settings. Holds no secrets: API keys live in the secret store. */
@Entity
@Access(AccessType.FIELD)
@Table(name = "background_check_settings")
public class BackgroundCheckSettingsEntity extends AuditableEntity {

    @Id
    @Column(name = "tenant_id")
    private UUID tenantId;

    @Column(nullable = false, length = 32)
    private String provider;

    @Column(name = "provider_group_id", length = 128)
    private String providerGroupId;

    @Column(name = "adverse_wait_business_days", nullable = false)
    private int adverseWaitBusinessDays = 5;

    protected BackgroundCheckSettingsEntity() {}

    public BackgroundCheckSettingsEntity(UUID tenantId, String provider) {
        this.tenantId = tenantId;
        this.provider = provider;
    }

    public UUID getTenantId() { return tenantId; }
    public String getProvider() { return provider; }
    public void setProvider(String provider) { this.provider = provider; }
    public String getProviderGroupId() { return providerGroupId; }
    public void setProviderGroupId(String providerGroupId) { this.providerGroupId = providerGroupId; }
    public int getAdverseWaitBusinessDays() { return adverseWaitBusinessDays; }
    public void setAdverseWaitBusinessDays(int days) { this.adverseWaitBusinessDays = days; }
}

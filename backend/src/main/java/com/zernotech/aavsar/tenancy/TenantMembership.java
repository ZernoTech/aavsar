package com.zernotech.aavsar.tenancy;

import jakarta.persistence.*;
import java.time.Instant;
import org.hibernate.annotations.Immutable;

@Entity
@Immutable
@Table(name = "tenant_memberships")
public class TenantMembership {
    @EmbeddedId
    private MembershipId id;

    @Column(name = "role_code")
    private String roleCode;
    private boolean active;

    @Column(name = "created_at")
    private Instant createdAt;

    protected TenantMembership() {}

    public MembershipId getId() { return id; }
    public String getRoleCode() { return roleCode; }
    public boolean isActive() { return active; }
    public Instant getCreatedAt() { return createdAt; }
}

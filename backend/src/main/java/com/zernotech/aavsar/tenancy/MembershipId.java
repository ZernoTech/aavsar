package com.zernotech.aavsar.tenancy;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.io.Serializable;
import java.util.UUID;

@Embeddable
public record MembershipId(
        @Column(name = "tenant_id") UUID tenantId,
        @Column(name = "user_id") UUID userId
) implements Serializable {}

package com.zernotech.aavsar.tenancy;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

@Entity
@Immutable
@Table(name = "tenants")
public class Tenant {
    @Id
    private UUID id;

    private String name;
    private boolean active;

    @Column(name = "created_at")
    private Instant createdAt;

    protected Tenant() {}

    public UUID getId() { return id; }
    public String getName() { return name; }
    public boolean isActive() { return active; }
    public Instant getCreatedAt() { return createdAt; }
}

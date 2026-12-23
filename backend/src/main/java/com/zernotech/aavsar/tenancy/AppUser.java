package com.zernotech.aavsar.tenancy;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

@Entity
@Immutable
@Table(name = "app_users")
public class AppUser {
    @Id
    private UUID id;

    private String email;
    private boolean active;

    @Column(name = "created_at")
    private Instant createdAt;

    protected AppUser() {}

    public UUID getId() { return id; }
    public String getEmail() { return email; }
    public boolean isActive() { return active; }
    public Instant getCreatedAt() { return createdAt; }
}

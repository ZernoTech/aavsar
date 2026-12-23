package com.zernotech.aavsar.tenancy;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.repository.Repository;

public interface AppUserRepository extends Repository<AppUser, UUID> {
    Optional<AppUser> findByIdAndActiveTrue(UUID id);
}

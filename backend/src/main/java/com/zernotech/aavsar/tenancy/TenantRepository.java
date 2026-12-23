package com.zernotech.aavsar.tenancy;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.repository.Repository;

public interface TenantRepository extends Repository<Tenant, UUID> {
    Optional<Tenant> findByIdAndActiveTrue(UUID id);
}

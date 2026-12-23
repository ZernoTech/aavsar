package com.zernotech.aavsar.tenancy;

import java.util.Optional;
import java.util.UUID;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

public interface TenantMembershipRepository extends Repository<TenantMembership, MembershipId> {
    Optional<TenantMembership> findByIdAndActiveTrue(MembershipId id);

    @Query(value = """
        SELECT rp.permission_code FROM tenant_memberships m
        JOIN tenants t ON t.id = m.tenant_id
        JOIN app_users u ON u.id = m.user_id
        JOIN role_permissions rp ON rp.role_code = m.role_code
        WHERE m.user_id = ?1 AND m.tenant_id = ?2 AND m.active AND t.active AND u.active
        ORDER BY rp.permission_code
        """, nativeQuery = true)
    List<String> permissions(UUID userId, UUID tenantId);
}

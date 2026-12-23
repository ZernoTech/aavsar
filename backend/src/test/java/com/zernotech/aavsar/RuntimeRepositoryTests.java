package com.zernotech.aavsar;

import com.zernotech.aavsar.tenancy.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@EnabledIfEnvironmentVariable(named = "AAVSAR_TEST_FIXTURES", matches = "true")
class RuntimeRepositoryTests {
    @Autowired JdbcTemplate jdbc;
    @Autowired TenantRepository tenants;
    @Autowired AppUserRepository users;
    @Autowired TenantMembershipRepository memberships;

    @Test
    @Transactional
    void onlySelectedMembershipIsVisible() {
        UUID user = new UUID(0, 17);
        UUID tenant = new UUID(0, 1);
        UUID other = new UUID(0, 2);
        assertEquals("aavsar_runtime", jdbc.queryForObject("select current_user", String.class));
        assertTrue(tenants.findByIdAndActiveTrue(tenant).isEmpty());
        jdbc.queryForMap("select set_config('aavsar.user_id', ?, true), set_config('aavsar.tenant_id', ?, true)",
                user.toString(), tenant.toString());
        assertEquals("Rose Hall", tenants.findByIdAndActiveTrue(tenant).orElseThrow().getName());
        assertEquals("owner@example.test", users.findByIdAndActiveTrue(user).orElseThrow().getEmail());
        assertEquals("OWNER", memberships.findByIdAndActiveTrue(new MembershipId(tenant, user))
                .orElseThrow().getRoleCode());
        assertTrue(memberships.permissions(user, tenant).contains("members.manage"));
        assertTrue(tenants.findByIdAndActiveTrue(other).isEmpty());
        assertTrue(memberships.permissions(user, other).isEmpty());
    }
}

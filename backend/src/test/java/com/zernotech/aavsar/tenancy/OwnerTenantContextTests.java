package com.zernotech.aavsar.tenancy;

import static org.junit.jupiter.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {"server.address=127.0.0.1", "ZERNO_MAIL_MODE=preview"})
@EnabledIfEnvironmentVariable(named = "AAVSAR_TEST_FIXTURES", matches = "true")
class OwnerTenantContextTests {
    @Autowired OwnerTenantContext context;
    @Autowired JdbcTemplate db;

    private UsernamePasswordAuthenticationToken login(String name, String role) {
        return UsernamePasswordAuthenticationToken.authenticated(name, null,
            AuthorityUtils.createAuthorityList(role));
    }

    @Test
    void requiresAnExistingTransaction() {
        var owner = login(UUID.randomUUID() + ":" + UUID.randomUUID(), "ROLE_OWNER");
        assertThrows(IllegalTransactionStateException.class, () -> context.bind(owner));
    }

    @Test
    @Transactional
    void rejectsStaffAndMalformedIdentitiesWithoutChangingTheCurrentScope() {
        UUID user = UUID.randomUUID();
        UUID tenant = UUID.randomUUID();
        context.bind(login(user + ":" + tenant, "ROLE_OWNER"));
        for (var invalid : java.util.List.of(
                login(UUID.randomUUID() + ":" + UUID.randomUUID(), "ROLE_STAFF"),
                login("invalid:identity", "ROLE_OWNER"),
                login(user + ":" + tenant + ":1", "ROLE_OWNER"))) {
            var ex = assertThrows(ResponseStatusException.class, () -> context.bind(invalid));
            assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        }
        assertEquals(user, db.queryForObject("select aavsar_user_id()", UUID.class));
        assertEquals(tenant, db.queryForObject("select aavsar_tenant_id()", UUID.class));
    }
}

package com.zernotech.aavsar.tenancy;

import java.security.Principal;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Bind the authenticated owner to the current database transaction for row-level security. */
@Component
@Profile("runtime")
public class OwnerTenantContext {
    private final JdbcTemplate db;

    public OwnerTenantContext(JdbcTemplate db) {
        this.db = db;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void bind(Principal principal) {
        if (!(principal instanceof Authentication auth) || !auth.isAuthenticated()
                || auth.getAuthorities().stream().noneMatch(a -> "ROLE_OWNER".equals(a.getAuthority()))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        String[] ids = auth.getName().split(":", -1);
        if (ids.length != 2) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        UUID user;
        UUID tenant;
        try {
            user = UUID.fromString(ids[0]);
            tenant = UUID.fromString(ids[1]);
        } catch (IllegalArgumentException invalidIdentity) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        db.queryForMap("select set_config('aavsar.user_id',?,true),set_config('aavsar.tenant_id',?,true)",
            user.toString(), tenant.toString());
    }
}

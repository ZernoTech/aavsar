package com.zernotech.aavsar.tenancy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@Profile("runtime")
class RuntimeDatabaseCheck implements InitializingBean {
    private static final Logger log = LoggerFactory.getLogger(RuntimeDatabaseCheck.class);
    private final JdbcTemplate jdbc;

    RuntimeDatabaseCheck(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void afterPropertiesSet() {
        Boolean restricted = jdbc.queryForObject("""
                SELECT current_user = 'aavsar_runtime'
                   AND session_user = current_user
                   AND row_security_active('public.tenants')
                   AND row_security_active('public.app_users')
                   AND row_security_active('public.tenant_memberships')
                   AND NOT EXISTS (SELECT FROM public.tenants)
                   AND NOT EXISTS (SELECT FROM public.app_users)
                   AND NOT EXISTS (SELECT FROM public.tenant_memberships)
                """, Boolean.class);
        if (!Boolean.TRUE.equals(restricted)) {
            throw new IllegalStateException("Runtime requires aavsar_runtime with active tenant row security");
        }
        log.info("Verified aavsar_runtime and active row security on all three tenant identity tables");
    }
}

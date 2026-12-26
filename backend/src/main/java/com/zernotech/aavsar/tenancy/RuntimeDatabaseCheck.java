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
        // Include future business tables automatically. Authentication secrets are
        // accessed through functions only, never directly by the runtime login.
        var unsafe = jdbc.queryForList("""
                SELECT c.relname::text
                FROM pg_catalog.pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
                  AND CASE WHEN c.relname IN ('owner_requests','owner_credentials','staff_access')
                      THEN has_any_column_privilege(c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                           OR has_table_privilege(c.oid, 'DELETE,TRUNCATE,TRIGGER')
                      ELSE EXISTS (SELECT FROM pg_catalog.pg_attribute a
                                   WHERE a.attrelid=c.oid AND a.attname='tenant_id' AND NOT a.attisdropped)
                           AND (NOT row_security_active(c.oid) OR NOT c.relforcerowsecurity
                                OR has_table_privilege(c.oid, 'TRUNCATE'))
                      END
                ORDER BY c.relname
                """, String.class);
        if (!unsafe.isEmpty()) {
            throw new IllegalStateException("Unsafe tenant table protection or credential grants on " + unsafe);
        }
        log.info("Verified aavsar_runtime, tenant table protection and credential restrictions");
    }
}

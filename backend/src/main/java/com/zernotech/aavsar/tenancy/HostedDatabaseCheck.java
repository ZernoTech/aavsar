package com.zernotech.aavsar.tenancy;

import com.zernotech.aavsar.DeploymentGuard;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Check the connected server itself, independently of installed client tools. */
@Component
@Lazy(false)
@Profile({"runtime","platform"})
class HostedDatabaseCheck {
    HostedDatabaseCheck(Environment env, JdbcTemplate jdbc) {
        if (DeploymentGuard.local(env)) return;
        if (!supported(jdbc.queryForObject("show server_version_num", Integer.class))) {
            throw new IllegalStateException("Hosted services require qualified PostgreSQL 16.16 or later in series 16");
        }
        if (!Boolean.TRUE.equals(jdbc.queryForObject("""
                select session_user=current_user and current_user=?
                    and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
                    and not exists (select from pg_auth_members m where m.member=r.oid)
                from pg_roles r where r.rolname=current_user
                """, Boolean.class, "aavsar_" + env.getActiveProfiles()[0]))) {
            throw new IllegalStateException("Hosted service requires its unprivileged, standalone database identity");
        }
    }

    static boolean supported(Integer version) {
        return version != null && version >= 160016 && version < 170000;
    }
}

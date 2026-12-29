package com.zernotech.aavsar.auth;

import com.zernotech.aavsar.tenancy.OwnerTenantContext;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
@Profile("runtime")
class SubscriptionService {
    private final JdbcTemplate db;
    private final OwnerTenantContext tenant;
    private final JsonMapper mapper;

    SubscriptionService(JdbcTemplate db, OwnerTenantContext tenant, JsonMapper mapper) {
        this.db = db;
        this.tenant = tenant;
        this.mapper = mapper;
    }

    boolean isOpen(UUID business) {
        return Boolean.TRUE.equals(db.queryForObject("select public.subscription_open(?)", Boolean.class, business));
    }

    @Transactional
    public void renew(Principal principal, UUID plan) {
        tenant.bind(principal);
        if (!Boolean.TRUE.equals(db.queryForObject("select public.request_plan(?)", Boolean.class, plan))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    @Transactional(readOnly = true)
    public Map<String, Object> ownerProfile(Principal principal) {
        tenant.bind(principal);
        var profile = db.queryForList("""
            select t.id, t.name, u.email, m.role_code, t.trial_started_at, t.trial_ends_at,
                   now() < t.trial_ends_at as trial_active,
                   public.subscription_state(t) as subscription_status,
                   t.paid_until, t.grace_until, t.renewal_requested_at,
                   t.current_plan::text, t.requested_plan::text, public.plan_catalog()::text as plans,
                   public.owner_subscription_history()::text as renewals,
                   (select count(*) from public.halls where tenant_id=t.id and active) as space_count,
                   (select count(*) from public.venue_staff where tenant_id=t.id and active) as staff_count
            from tenants t join tenant_memberships m on m.tenant_id = t.id
            join app_users u on u.id = m.user_id
            where m.role_code = 'OWNER' and t.id = aavsar_tenant_id() and u.id = aavsar_user_id()
            """).stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        for (String field : List.of("current_plan", "requested_plan", "plans", "renewals")) {
            profile.computeIfPresent(field, (key, value) -> mapper.readTree(value.toString()));
        }
        return profile;
    }
}

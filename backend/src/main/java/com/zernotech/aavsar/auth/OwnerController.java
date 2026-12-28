package com.zernotech.aavsar.auth;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
@Profile("runtime")
class OwnerController {
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;

    OwnerController(JdbcTemplate db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
    }

    record Registration(@NotBlank @Email @Size(max=254) String email,
                        @NotBlank @Size(max=150) String business) {}
    record Activation(@NotNull UUID code, @NotBlank @Size(min=15, max=128) String password) {}

    @GetMapping("/csrf")
    Map<String,String> csrf(CsrfToken token) {
        return Map.of("token", token.getToken());
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void register(@Valid @RequestBody Registration request) {
        db.queryForObject("select public.request_owner(?, ?)", Object.class,
                request.email().strip(), request.business().strip());
    }

    @PostMapping("/activate")
    @ResponseStatus(HttpStatus.CREATED)
    void activate(@Valid @RequestBody Activation request) {
        UUID id = db.queryForObject("select public.activate_owner(?, ?)", UUID.class,
                request.code().toString(), passwords.encode(request.password()));
        if (id == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    @PostMapping("/activate-staff")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String,String> activateStaff(@Valid @RequestBody Activation request) {
        String handle=db.queryForObject("select public.activate_staff(?,?)",String.class,
                request.code().toString(),passwords.encode(request.password()));
        if (handle==null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return Map.of("login",handle);
    }

    @PostMapping("/renewal")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void renew(Principal principal, @RequestBody Map<String,UUID> request) {
        String[] ids = principal.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id', ?, true), set_config('aavsar.tenant_id', ?, true)",
                ids[0], ids[1]);
        if (!Boolean.TRUE.equals(db.queryForObject("select public.request_plan(?)", Boolean.class, request.get("plan")))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    @GetMapping("/me")
    @Transactional(readOnly=true)
    Object me(Principal principal) {
        String[] identity = principal.getName().split(":");
        if (identity.length==3) {
            String profile=db.queryForObject("select public.employee_workspace(?,?,?)",String.class,
                    UUID.fromString(identity[0]),UUID.fromString(identity[1]),UUID.fromString(identity[2]));
            if(profile==null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            return new tools.jackson.databind.json.JsonMapper().readTree(profile);
        }
        db.queryForMap("select set_config('aavsar.user_id', ?, true), set_config('aavsar.tenant_id', ?, true)",
                identity[0], identity[1]);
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
        var mapper = new tools.jackson.databind.json.JsonMapper();
        for (String field : List.of("current_plan","requested_plan","plans","renewals")) {
            profile.computeIfPresent(field, (key,value) -> mapper.readTree(value.toString()));
        }
        return profile;
    }
}
